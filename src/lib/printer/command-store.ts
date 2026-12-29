/**
 * 印刷の指示の読み書き。状態の移り変わりは、条件を付けた `updateMany` で1回だけ起こす
 * （同じ指示が2回渡ったり、取り消した指示が始まったりしないように）。
 *
 * DBテストから直接読めるように、`@/` の別名と `lib/db.ts` は使わない。
 */
import type { PrismaClient } from "@prisma/client";
import { buildViews, normalizeMaterial } from "../filament/calc.ts";
import type { createFilamentStore } from "../filament/store.ts";
import {
  COMMAND_TTL_MS,
  commandPhase,
  isExecuting,
  isInFlight,
  NOT_RECEIVING_REASON,
  RECEIVE_TIMEOUT_MS,
  SEEN_WRITE_MS,
  printerBlocker,
  stoppableJob,
  type CommandPhase,
} from "./command.ts";
import { buildView, type PrinterRecord } from "./state.ts";

/** 指示を出せないとき。メッセージはそのまま画面へ出す */
export class CommandError extends Error {}

export type StartRequest = {
  /** 印刷の記録を結ぶファイル。スライス結果を送るときは、その元ファイル */
  fileId: number;
  /** 転送する中身がスライス結果のときの、ドライブのファイルID */
  sliceDriveFileId?: string | null;
  jobName: string;
  md5: string;
  size: bigint;
  material: string;
};

/** 収集が指示の受け口を最後に呼んだ時刻を持つ `app_settings` のキー */
const SEEN_KEY = "printer_command_seen";

export function createCommandStore(
  prisma: PrismaClient,
  filament: ReturnType<typeof createFilamentStore>,
  readPrinter: () => Promise<PrinterRecord | null>,
) {
  async function seenAt(): Promise<number | null> {
    const row = await prisma.appSetting.findUnique({ where: { key: SEEN_KEY } });
    const time = row ? Date.parse(row.value) : NaN;
    return Number.isNaN(time) ? null : time;
  }

  /** 認証を通った収集の呼び出しを記録する。毎回は書かない */
  async function markSeen(now = new Date()): Promise<void> {
    const seen = await seenAt();
    if (seen !== null && Math.abs(now.getTime() - seen) < SEEN_WRITE_MS) return;
    const value = now.toISOString();
    await prisma.appSetting.upsert({ where: { key: SEEN_KEY }, create: { key: SEEN_KEY, value }, update: { value } });
  }

  /** DeskMiniが指示を受け取れているか */
  async function receiving(now = new Date()): Promise<boolean> {
    const seen = await seenAt();
    if (seen !== null && now.getTime() - seen < RECEIVE_TIMEOUT_MS) return true;
    const open = await prisma.printCommand.findMany({ where: { status: { in: ["claimed", "sending"] } } });
    return open.some((command) => isExecuting(command, now));
  }

  /** プリンターと使用中のスプールが、いま開始を受けられるか。受けられないなら理由 */
  async function printerStartBlocker(material: string | null, now: Date): Promise<string | null> {
    const [record, document] = await Promise.all([readPrinter(), filament.read()]);
    const blocker = printerBlocker(buildView(record, now));
    if (blocker) return blocker;
    const spool = buildViews(document).find((item) => item.active);
    if (!spool) return "使用中のスプールが選ばれていません";
    return spool.material === normalizeMaterial(material) ? null : "使用中のスプールの素材がファイルと違います";
  }

  /** 開始の指示を出せない理由。指示を受け取れるかも確かめる */
  async function startBlocker(material: string | null, now: Date): Promise<string | null> {
    const blocker = await printerStartBlocker(material, now);
    if (blocker) return blocker;
    return (await receiving(now)) ? null : NOT_RECEIVING_REASON;
  }

  async function latest(kind: "start" | "stop", now: Date) {
    const command = await prisma.printCommand.findFirst({ where: { kind }, orderBy: { id: "desc" } });
    return command && { ...command, phase: commandPhase(command, now) as CommandPhase };
  }

  /** プリンターの印刷の、いちばん新しい記録の番号（無ければ 0）。新しい印刷が始まると変わる */
  async function lastPrintId(db: Pick<PrismaClient, "print"> = prisma): Promise<number> {
    const { _max } = await db.print.aggregate({ where: { manual: false }, _max: { id: true } });
    return _max.id ?? 0;
  }

  return {
    startBlocker,
    markSeen,
    receiving,
    latest,
    lastPrintId: () => lastPrintId(),

    /** `confirmedPrint` は、プレートが空だと確かめたときの `lastPrintId()`。そのあとに印刷があれば出さない */
    async createStart(request: StartRequest, confirmedPrint: number, now = new Date()) {
      const blocker = await startBlocker(request.material, now);
      if (blocker) throw new CommandError(blocker);
      // 同時に2回押しても1件になるように、在庫と同じ行ロックの中で確かめて作る
      return filament.update(async (_document, tx) => {
        if ((await lastPrintId(tx)) !== confirmedPrint) {
          throw new CommandError("確かめたあとに別の印刷がありました。プレートが空か、もう一度確かめてください");
        }
        const previous = await tx.printCommand.findFirst({ where: { kind: "start" }, orderBy: { id: "desc" } });
        if (previous && isInFlight(commandPhase(previous, now))) {
          throw new CommandError("前の開始の指示が終わっていません");
        }
        return tx.printCommand.create({
          data: {
            ...request,
            kind: "start",
            status: "pending",
            createdAt: now,
            expiresAt: new Date(now.getTime() + COMMAND_TTL_MS),
          },
        });
      });
    },

    /** `confirmedKey` は、確認画面で「止める」を選んだ印刷の番号。いま動いている印刷と違えば出さない */
    async createStop(confirmedKey: string | null, now = new Date()) {
      const job = stoppableJob(buildView(await readPrinter(), now));
      if (!job) throw new CommandError("印刷中ではありません");
      const { name: jobName, printKey } = job;
      if (!printKey) throw new CommandError("止める印刷を見分けられません。少し待ってやり直すか、プリンター本体で止めてください");
      if (printKey !== confirmedKey) {
        throw new CommandError("確認した印刷と同じか確かめられませんでした。いまの印刷を見て、もう一度「印刷を止める」を押してください");
      }
      return filament.update(async (_document, tx) => {
        const previous = await tx.printCommand.findFirst({ where: { kind: "stop" }, orderBy: { id: "desc" } });
        if (previous?.printKey === printKey && isInFlight(commandPhase(previous, now))) return previous;
        return tx.printCommand.create({
          data: {
            kind: "stop",
            status: "pending",
            jobName,
            printKey,
            createdAt: now,
            expiresAt: new Date(now.getTime() + COMMAND_TTL_MS),
          },
        });
      });
    },

    /** 開始の許可を出す前だけ取り消せる */
    async cancel(id: number): Promise<boolean> {
      const { count } = await prisma.printCommand.updateMany({
        where: { id, kind: "start", status: { in: ["pending", "claimed"] } },
        data: { status: "canceled" },
      });
      return count === 1;
    },

    async dismiss(id: number, now = new Date()): Promise<void> {
      await prisma.printCommand.updateMany({ where: { id }, data: { dismissedAt: now } });
    },

    /** 収集が次の指示を受け取る。停止を先に渡す。渡した指示は二度と渡さない */
    async claim(now = new Date()) {
      await markSeen(now);
      const command = await prisma.printCommand.findFirst({
        where: { status: "pending", expiresAt: { gt: now } },
        orderBy: [{ kind: "desc" }, { id: "asc" }],
      });
      if (!command) return null;
      const { count } = await prisma.printCommand.updateMany({
        where: { id: command.id, status: "pending" },
        data: { status: "claimed", claimedAt: now },
      });
      return count === 1 ? command : null;
    },

    /** 転送が終わり、開始を送る直前。期限・取り消し・いまの状態を確かめ直す */
    async go(id: number, now = new Date()): Promise<{ ok: true } | { ok: false; reason: string }> {
      const command = await prisma.printCommand.findUnique({ where: { id } });
      if (!command || command.kind !== "start" || command.status !== "claimed") {
        return { ok: false, reason: "指示は取り消されています" };
      }
      const printed = await prisma.print.count({ where: { manual: false, startedAt: { gte: command.createdAt } } });
      const blocker =
        now >= command.expiresAt
          ? "指示の期限（2分）が過ぎました"
          : printed > 0
            ? "指示のあとに別の印刷がありました。プレートを確かめてください"
            : await printerStartBlocker(command.material, now);
      const { count } = await prisma.printCommand.updateMany({
        where: { id, status: "claimed" },
        data: blocker ? { status: "failed", message: blocker } : { status: "sending" },
      });
      if (count !== 1) return { ok: false, reason: "指示は取り消されています" };
      return blocker ? { ok: false, reason: blocker } : { ok: true };
    },

    /** 収集の報告。受け取った指示にだけ書き、終わった指示は変えない */
    async result(id: number, result: "sent" | "failed" | "unknown", message: string | null, now = new Date()) {
      const { count } = await prisma.printCommand.updateMany({
        where: { id, status: { in: ["claimed", "sending"] } },
        data: { status: result, message, sentAt: result === "sent" ? now : undefined },
      });
      return count === 1;
    },

    /** 転送するファイル。受け取った開始の指示で、期限内のときだけ */
    fileOf(id: number, now = new Date()) {
      return prisma.printCommand.findFirst({
        where: { id, kind: "start", status: "claimed", expiresAt: { gt: now } },
        include: { file: true },
      });
    },
  };
}
