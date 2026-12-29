/**
 * スライスの依頼と結果の読み書き。状態の移り変わりは、依頼の番号（`attempt`）を条件に付けた
 * `updateMany` で起こす（依頼し直したあとに、古い報告が新しい依頼を書き換えないように）。
 *
 * DBテストから直接読めるように、`@/` の別名と `lib/db.ts` は使わない。
 */
import type { PrismaClient } from "@prisma/client";
import {
  SLICE_MATERIALS,
  isSliceable,
  slicePhase,
  type SliceOptions,
  type SliceReport,
  type SliceStage,
} from "./slice.ts";

/** 依頼できないとき。メッセージはそのまま画面へ出す */
export class SliceError extends Error {}

/** subpcが依頼の受け口を最後に呼んだ時刻を持つ `app_settings` のキー */
const SEEN_KEY = "slicer_seen";
/** スライサーのGoogle認証の設定が揃っているか（`ready` / `missing`）を持つキー */
const DRIVE_KEY = "slicer_drive";
const SEEN_WRITE_MS = 30_000;
/** 収集（collector）とスライサーが扱える上限 */
const MAX_SOURCE_BYTES = BigInt(100 * 1024 * 1024);

export function createSliceStore(prisma: PrismaClient) {
  async function seenAt(): Promise<number | null> {
    const row = await prisma.appSetting.findUnique({ where: { key: SEEN_KEY } });
    const time = row ? Date.parse(row.value) : NaN;
    return Number.isNaN(time) ? null : time;
  }

  async function markSeen(now: Date): Promise<void> {
    const seen = await seenAt();
    if (seen !== null && Math.abs(now.getTime() - seen) < SEEN_WRITE_MS) return;
    const value = now.toISOString();
    await prisma.appSetting.upsert({ where: { key: SEEN_KEY }, create: { key: SEEN_KEY, value }, update: { value } });
  }

  async function markDrive(ready: boolean): Promise<void> {
    const value = ready ? "ready" : "missing";
    const row = await prisma.appSetting.findUnique({ where: { key: DRIVE_KEY } });
    if (row?.value === value) return;
    await prisma.appSetting.upsert({ where: { key: DRIVE_KEY }, create: { key: DRIVE_KEY, value }, update: { value } });
  }

  return {
    /** スライサーの状態の元になる値。判定は `slicerState()` */
    async slicer(now = new Date()) {
      const [seen, drive, running] = await Promise.all([
        seenAt(),
        prisma.appSetting.findUnique({ where: { key: DRIVE_KEY } }),
        prisma.slice.findMany({
          where: { status: "running" },
          select: { status: true, claimedAt: true, heartbeatAt: true, sourceMd5: true },
        }),
      ]);
      return {
        seenAt: seen,
        driveReady: drive ? drive.value === "ready" : null,
        // 処理中のスライサーは次の依頼を取りに来ない。途中で止まったまま残った行は数えない
        busy: running.some((row) => slicePhase(row, row.sourceMd5, now) === "slicing"),
      };
    },

    async request(fileId: number, options: SliceOptions, material: string | null, now = new Date()): Promise<void> {
      const file = await prisma.workFile.findFirst({ where: { id: fileId, present: true }, include: { slice: true } });
      if (!file || !isSliceable(file)) throw new SliceError("このファイルはスライスできません");
      if (!file.md5) throw new SliceError("ファイルの内容を確かめられません。「今すぐ取り込む」を実行してください");
      if (file.size > MAX_SOURCE_BYTES) throw new SliceError("ファイルが100MBを超えるため、スライスできません");
      if (material === null) throw new SliceError("使用中のスプールが選ばれていません");
      if (!SLICE_MATERIALS.includes(material)) {
        throw new SliceError(`${material} は画面からのスライスに対応していません（${SLICE_MATERIALS.join("・")} だけです）`);
      }
      const data = {
        status: "pending",
        ...options,
        material,
        sourceMd5: file.md5,
        message: null,
        md5: null,
        requestedAt: now,
        claimedAt: null,
        finishedAt: null,
        stage: null,
        heartbeatAt: null,
      };
      const previous = file.slice;
      if (!previous) {
        // 同時に2回押しても、fileId の一意制約で1件になる
        await prisma.slice.createMany({ data: { fileId, ...data }, skipDuplicates: true });
        return;
      }
      const busy = "スライスしている最中です。終わってからやり直してください";
      if (slicePhase(previous, file.md5, now) === "slicing") throw new SliceError(busy);
      // 読んだあとに subpc が受け取った依頼は上書きしない（受け取りは attempt を変えないので、状態も条件にする）
      const { count } = await prisma.slice.updateMany({
        where: { id: previous.id, attempt: previous.attempt, status: previous.status },
        data: { ...data, attempt: previous.attempt + 1 },
      });
      if (count !== 1) throw new SliceError(busy);
    },

    /**
     * subpcが次の依頼を受け取る。渡した依頼は二度と渡さない。
     * `driveReady` を送らない古い版は処理中の応答もしないので、応答の時刻を空のままにする。
     */
    async claim(now = new Date(), driveReady: boolean | null = null) {
      await markSeen(now);
      if (driveReady !== null) await markDrive(driveReady);
      const slice = await prisma.slice.findFirst({
        where: { status: "pending" },
        orderBy: [{ requestedAt: "asc" }, { id: "asc" }],
        include: { file: true },
      });
      if (!slice) return null;
      const usable = slice.file.present && slice.file.md5 === slice.sourceMd5;
      const { count } = await prisma.slice.updateMany({
        where: { id: slice.id, attempt: slice.attempt, status: "pending" },
        data: usable
          ? { status: "running", claimedAt: now, heartbeatAt: driveReady === null ? null : now }
          : { status: "failed", message: "依頼したあとに元のファイルが変わりました", finishedAt: now },
      });
      return count === 1 && usable ? slice : null;
    },

    /** 受け取った依頼。元ファイルの取得と、報告の確認に使う */
    running(id: number, attempt: number) {
      return prisma.slice.findFirst({ where: { id, attempt, status: "running" }, include: { file: true } });
    },

    /** 処理中の応答。依頼し直された後や、終わった依頼への応答は無視する */
    async progress(id: number, attempt: number, stage: SliceStage | null, now = new Date()): Promise<boolean> {
      await markSeen(now);
      const { count } = await prisma.slice.updateMany({
        where: { id, attempt, status: "running" },
        data: { heartbeatAt: now, ...(stage && { stage }) },
      });
      return count === 1;
    },

    async report(id: number, report: SliceReport, now = new Date()): Promise<boolean> {
      const { count } = await prisma.slice.updateMany({
        where: { id, attempt: report.attempt, status: "running" },
        data: report.ok
          ? {
              status: "done",
              driveFileId: report.driveFileId,
              md5: report.md5,
              bedTemp: report.bedTemp,
              layerHeight: report.layerHeight,
              usedG: report.usedG,
              minutes: report.minutes,
              finishedAt: now,
            }
          : {
              status: "failed",
              message: report.message,
              driveFileId: report.driveFileId,
              stage: report.stage,
              finishedAt: now,
            },
      });
      return count === 1;
    },
  };
}
