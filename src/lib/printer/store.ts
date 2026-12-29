/**
 * プリンターの状態と印刷の記録の読み書き。
 *
 * **書き込みはすべてフィラメントの `update()` の中で行う。** 状態の保存・印刷の記録・使用量の差し引きが
 * 1つのトランザクションになり、途中で失敗しても遷移だけが消費されることがない。
 * 受信と「取り出した」も同じロックで1本ずつになる。
 *
 * DBテストから直接読めるように、`@/` の別名と `lib/db.ts` は使わない。
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { recordAutoUsage, type AutoUsageOutcome } from "../filament/ops.ts";
import type { createFilamentStore } from "../filament/store.ts";
import { recordNotices } from "../push/notices.ts";
import { cleanText } from "../filament/calc.ts";
import { commandPhase } from "./command.ts";
import { matchFile } from "./match.ts";
import { planPrint, type PrintPlan } from "./prints.ts";
import {
  applyPost,
  isActive,
  type PrinterPost,
  type PrinterRecord,
  type Snapshot,
  type TransitionEvent,
} from "./state.ts";

/** 最新の状態を1件だけ持つ `app_settings` のキー */
const STATE_KEY = "printer_state";

export type IngestResult = { events: TransitionEvent[]; filament?: AutoUsageOutcome };

function parseRecord(value: string | undefined): PrinterRecord | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as PrinterRecord;
  } catch {
    return null;
  }
}

export function createPrinterStore(prisma: PrismaClient, filament: ReturnType<typeof createFilamentStore>) {
  async function load(db: Prisma.TransactionClient) {
    const row = await db.appSetting.findUnique({ where: { key: STATE_KEY } });
    return parseRecord(row?.value);
  }

  async function save(db: Prisma.TransactionClient, record: PrinterRecord) {
    const value = JSON.stringify(record);
    await db.appSetting.upsert({ where: { key: STATE_KEY }, create: { key: STATE_KEY, value }, update: { value } });
  }

  /**
   * 受信した状態で指示の結果を確かめる。開始は、開始待ちのあいだに同じ名前の印刷が始まったら完了。
   * 要確認になった指示は、あとから同じ名前の別の印刷が始まっても変えない。
   * 開始を確かめた指示のファイルを返す（記録へ結ぶ）。
   */
  async function settleStart(tx: Prisma.TransactionClient, snapshot: Snapshot, now: Date) {
    if (!isActive(snapshot.state)) return null;
    const open = await tx.printCommand.findMany({ where: { kind: "start", status: { in: ["sending", "sent"] } } });
    let started: { jobName: string; fileId: number | null } | null = null;
    for (const command of open) {
      if (commandPhase(command, now) !== "starting" || cleanText(command.jobName, 255) !== snapshot.job.name) continue;
      await tx.printCommand.update({ where: { id: command.id }, data: { status: "confirmed" } });
      started = command;
    }
    return started;
  }

  /**
   * 停止は、対象の印刷が途中で止まったら完了、最後まで終わったら失敗。プリンターの応答が無かった指示
   * （unknown）も同じように確かめる。claimed は、まだ送っていないかもしれないので触らない。
   */
  async function settleStop(tx: Prisma.TransactionClient, ended: PrinterRecord["ended"]) {
    if (!ended) return;
    await tx.printCommand.updateMany({
      where: { kind: "stop", printKey: ended.printKey, status: { in: ["sent", "unknown"] } },
      data:
        ended.state === "failed"
          ? { status: "confirmed", message: null }
          : { status: "failed", message: "止まる前に、印刷が最後まで終わりました" },
    });
  }

  return {
    read: () => load(prisma),

    ingest(post: PrinterPost, now = new Date()): Promise<IngestResult> {
      return filament.update(async (document, tx) => {
        const { record, before, events, newErrors, usage } = applyPost(await load(tx), post, now);
        await save(tx, record);

        let outcome: AutoUsageOutcome | undefined;
        if (usage) {
          outcome = recordAutoUsage(
            document,
            { grams: usage.grams, jobKey: usage.jobKey, jobName: usage.name, estimated: usage.estimated },
            now,
          );
        }
        if (!post.report || !record.snapshot) return { events, filament: outcome };
        const started = await settleStart(tx, record.snapshot, now);
        await settleStop(tx, record.ended);

        const open = await tx.print.findFirst({ where: { status: "printing" }, orderBy: { id: "desc" } });
        const plan: PrintPlan = planPrint(open, before, record.snapshot);
        if (open && plan.open) {
          const deducted = plan.open.ended && outcome === "recorded" && usage ? usage : null;
          const spool = deducted ? document.spools.find((item) => item.id === document.activeId) : undefined;
          await tx.print.update({
            where: { id: open.id },
            data: {
              status: plan.open.status,
              progress: plan.open.progress,
              endedAt: plan.open.ended ? now : undefined,
              deduction: plan.open.ended ? outcome : undefined,
              usedG: deducted?.grams,
              estimated: deducted?.estimated,
              usageKey: deducted?.jobKey,
              spoolName: spool?.name,
            },
          });
        }
        // 知らせる相手の印刷。印刷中に出たエラーなら、いま続いている記録
        let print = open && (plan.open?.ended || plan.open?.status === "printing") ? open : null;
        if (plan.create) {
          const files = await tx.workFile.findMany({ where: { present: true }, select: { id: true, path: true } });
          // アプリから始めた印刷は、名前の照合ではなく指示のファイルへ結ぶ
          const fileId =
            started && cleanText(started.jobName, 255) === plan.create.jobName
              ? started.fileId
              : matchFile(plan.create.jobName, files);
          print = await tx.print.create({ data: { ...plan.create, fileId, status: "printing", startedAt: now } });
        }
        await recordNotices(tx, {
          print,
          jobKey: record.snapshot.job.filament?.jobKey ?? null,
          ended: plan.open?.ended ? (plan.open.status === "finished" ? "finished" : "stopped") : null,
          progress: record.snapshot.job.progressPercent,
          newErrors,
          now,
        });
        return { events, filament: outcome };
      });
    },

    /** 「取り出した」。完了・停止のときだけ確認済みにする */
    async acknowledge(): Promise<void> {
      await filament.update(async (_document, tx) => {
        const record = await load(tx);
        const state = record?.snapshot?.state;
        if (record && (state === "finished" || state === "failed")) await save(tx, { ...record, acknowledged: true });
      });
    },

    recentPrints: (limit = 10) =>
      prisma.print.findMany({
        // 手で登録した過去の印刷は「最近の印刷」に混ぜない
        where: { manual: false },
        orderBy: { id: "desc" },
        take: limit,
        include: { file: { select: { id: true, path: true, workId: true, work: { select: { name: true } } } } },
      }),

    /** 画面で選び直した結び付けを保存する。null は解除。記録かファイルが無ければ保存せず false */
    async setFile(printId: number, fileId: number | null): Promise<boolean> {
      const select = { id: true };
      if (!(await prisma.print.findUnique({ where: { id: printId }, select }))) return false;
      if (fileId !== null && !(await prisma.workFile.findUnique({ where: { id: fileId }, select }))) return false;
      await prisma.print.update({ where: { id: printId }, data: { fileId }, select });
      return true;
    },
  };
}
