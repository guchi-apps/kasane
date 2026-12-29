/**
 * スライスの依頼と結果の読み書き。状態の移り変わりは、依頼の番号（`attempt`）を条件に付けた
 * `updateMany` で起こす（依頼し直したあとに、古い報告が新しい依頼を書き換えないように）。
 *
 * DBテストから直接読めるように、`@/` の別名と `lib/db.ts` は使わない。
 */
import type { PrismaClient } from "@prisma/client";
import { SLICE_MATERIALS, isSliceable, slicePhase, type SliceOptions, type SliceReport } from "./slice.ts";

/** 依頼できないとき。メッセージはそのまま画面へ出す */
export class SliceError extends Error {}

/** subpcが依頼の受け口を最後に呼んだ時刻を持つ `app_settings` のキー */
const SEEN_KEY = "slicer_seen";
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

  return {
    seenAt,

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

    /** subpcが次の依頼を受け取る。渡した依頼は二度と渡さない */
    async claim(now = new Date()) {
      await markSeen(now);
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
          ? { status: "running", claimedAt: now }
          : { status: "failed", message: "依頼したあとに元のファイルが変わりました", finishedAt: now },
      });
      return count === 1 && usable ? slice : null;
    },

    /** 受け取った依頼。元ファイルの取得と、報告の確認に使う */
    running(id: number, attempt: number) {
      return prisma.slice.findFirst({ where: { id, attempt, status: "running" }, include: { file: true } });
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
          : { status: "failed", message: report.message, driveFileId: report.driveFileId, finishedAt: now },
      });
      return count === 1;
    },
  };
}
