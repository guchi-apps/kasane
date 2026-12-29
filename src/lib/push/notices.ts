/**
 * 印刷の通知。遷移を受けたトランザクションの中で `planNotices` の行を足し、確定したあとに
 * `createPushService().deliver()` が送る。
 *
 * **同じ知らせを2回送らない**のが第一。`key` の一意制約と、送る前に付ける `claimedAt` で守る。
 * 送っている途中でプロセスが落ちた知らせは、送り直さない。
 */
import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { describeErrors } from "../printer/error-guide.ts";
import type { PushResult, PushTarget } from "./send.ts";

/** これより古い未送信は送らない（復旧した直後に、終わった話が届くのを防ぐ） */
const EXPIRES_MS = 60 * 60 * 1000;

export type NoticeInput = {
  /** いまの遷移で終わった・印刷中の記録。印刷と関係なく出たエラーでは null */
  print: { id: number; jobName: string } | null;
  /** 造形の識別子（読めたときだけ）。同じ造形が届き直して記録が増えても、同じ知らせは1つにする */
  jobKey: string | null;
  ended: "finished" | "stopped" | null;
  progress: number | null;
  /** 直前の状態には無かったエラー */
  newErrors: string[];
  now: Date;
};

type NoticeRow = { key: string; title: string; body: string; path: string };

export function planNotices({ print, jobKey, ended, progress, newErrors, now }: NoticeInput): {
  end: NoticeRow | null;
  errors: NoticeRow[];
} {
  const scope = !print ? `idle:${now.toISOString()}` : jobKey ? `job:${jobKey}` : `print:${print.id}`;
  const path = print ? `/prints/${print.id}` : "/";
  const stopped = `印刷が停止しました${progress === null ? "" : `（${progress}%）`}`;
  const name = print ? [print.jobName] : [];
  const described = [...name, ...describeErrors(newErrors)].join("・");
  // 説明を付けると長さを超えるときは、コードが欠けないように説明を外す
  const body = (described.length <= 500 ? described : [...name, ...newErrors].join("・")).slice(0, 500);
  return {
    end:
      print && ended
        ? {
            key: `${scope}:end`,
            title: ended === "finished" ? "印刷が終わりました" : stopped,
            body,
            path,
          }
        : null,
    errors: newErrors.map((code) => ({
      key: `${scope}:error:${code}`,
      title: "プリンターでエラーが出ています",
      body,
      path,
    })),
  };
}

/**
 * まだ知らせていない行だけを足す。1回の受信で送るのは1通で、残りは「知らせた」ことだけを残す
 * （本文には、そのとき出たエラーがすべて入っている）。
 */
export async function recordNotices(tx: Prisma.TransactionClient, input: NoticeInput): Promise<void> {
  const { end, errors } = planNotices(input);
  const rows = end ? [end, ...errors] : errors;
  if (rows.length === 0) return;
  const existing = await tx.printNotice.findMany({
    where: { OR: [{ key: { in: rows.map((row) => row.key) } }, ...(input.print ? [{ path: rows[0].path }] : [])] },
    select: { key: true, path: true },
  });
  // 造形の識別子は印刷の途中で届くことがあり、キーの前半が変わる。同じ印刷の中では種類だけで比べる
  const kind = (key: string) => key.match(/:(end|error:[^:]*)$/)?.[1];
  const isKnown = (row: NoticeRow) =>
    existing.some((old) => old.key === row.key || (input.print && old.path === row.path && kind(old.key) === kind(row.key)));
  const fresh = rows.filter((row) => !isKnown(row));
  // 終わりの知らせが新しければそれ（先頭にある）。知らせ済みなら、新しいエラーを送る
  const sending = fresh[0];
  await tx.printNotice.createMany({
    data: fresh.map((row) => ({ ...row, createdAt: input.now, claimedAt: row === sending ? null : input.now })),
    skipDuplicates: true,
  });
}

export const hashEndpoint = (endpoint: string) => createHash("sha256").update(endpoint).digest("hex");

/** ブラウザの `PushSubscription.toJSON()` を確かめる。鍵の長さはRFC 8291のとおり */
export function parseSubscription(body: unknown): PushTarget | null {
  if (typeof body !== "object" || body === null) return null;
  const { endpoint, keys } = body as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } | null };
  const { p256dh, auth } = keys ?? {};
  if (typeof endpoint !== "string" || typeof p256dh !== "string" || typeof auth !== "string") return null;
  if (endpoint.length > 2048 || !URL.canParse(endpoint) || new URL(endpoint).protocol !== "https:") return null;
  if (p256dh.length > 100 || auth.length > 50) return null;
  if (Buffer.from(p256dh, "base64url").length !== 65 || Buffer.from(auth, "base64url").length !== 16) return null;
  return { endpoint, p256dh, auth };
}

export type PushMessage = { title: string; body: string; path: string; tag: string };

export function createPushService(prisma: PrismaClient, send: (target: PushTarget, payload: string) => Promise<PushResult>) {
  /** すべての端末へ送り、失効した登録を消す */
  async function broadcast(message: PushMessage): Promise<Record<PushResult, number>> {
    const targets = await prisma.pushSubscription.findMany();
    const results = await Promise.all(targets.map((target) => send(target, JSON.stringify(message))));
    const gone = targets.filter((_, index) => results[index] === "gone").map((target) => target.id);
    if (gone.length > 0) await prisma.pushSubscription.deleteMany({ where: { id: { in: gone } } });
    const count = { sent: 0, gone: 0, failed: 0, unknown: 0 };
    for (const result of results) count[result] += 1;
    return count;
  }

  return {
    broadcast,

    async deliver(now = new Date()): Promise<void> {
      const pending = await prisma.printNotice.findMany({
        where: { claimedAt: null, createdAt: { gte: new Date(now.getTime() - EXPIRES_MS) } },
        orderBy: { id: "asc" },
      });
      for (const { id, key, title, body, path } of pending) {
        // 同時に動いた相手より先に印を付けられたときだけ送る
        const claimed = await prisma.printNotice.updateMany({ where: { id, claimedAt: null }, data: { claimedAt: now } });
        if (claimed.count === 0) continue;
        const { sent, failed, unknown } = await broadcast({ title, body, path, tag: key });
        // どの端末にも確実に届いていないときだけ、次の受信で送り直す
        if (sent + unknown === 0 && failed > 0) await prisma.printNotice.update({ where: { id }, data: { claimedAt: null } });
      }
    },

    async subscribe({ endpoint, p256dh, auth }: PushTarget): Promise<void> {
      const endpointHash = hashEndpoint(endpoint);
      await prisma.pushSubscription.upsert({
        where: { endpointHash },
        create: { endpointHash, endpoint, p256dh, auth },
        update: { p256dh, auth },
      });
    },

    async unsubscribe(endpoint: string): Promise<void> {
      await prisma.pushSubscription.deleteMany({ where: { endpointHash: hashEndpoint(endpoint) } });
    },
  };
}
