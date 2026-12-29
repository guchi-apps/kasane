/**
 * iOSのウィジェットの鍵。ウィジェットはWebViewのログインを使えないので、ログイン済みのアプリが受け取って渡す。
 * **できるのは進捗を読むことと、自分自身を無効にすることだけ。** ほかの受け口の認証に使わない。
 */
import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { getAllowedEmail } from "../auth-rules.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
/** 使わないまま過ぎると失効する日数 */
export const UNUSED_DAYS = 90;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const cutoff = (now: Date) => new Date(now.getTime() - UNUSED_DAYS * DAY_MS);

/** `Bearer <鍵>` の鍵のハッシュ。形が違えば null */
function hashFrom(authorization: string | null): string | null {
  const token = authorization?.match(/^Bearer ([\w-]{43})$/)?.[1];
  return token ? hash(token) : null;
}

export function createWidgetTokens(prisma: Pick<PrismaClient, "widgetToken">, allowList?: string) {
  return {
    async issue(email: string, now = new Date()): Promise<string> {
      await prisma.widgetToken.deleteMany({ where: { lastUsedAt: { lt: cutoff(now) } } });
      const token = randomBytes(32).toString("base64url");
      await prisma.widgetToken.create({ data: { tokenHash: hash(token), email, createdAt: now, lastUsedAt: now } });
      return token;
    },

    async verify(authorization: string | null, now = new Date()): Promise<boolean> {
      const tokenHash = hashFrom(authorization);
      if (!tokenHash) return false;
      const row = await prisma.widgetToken.findUnique({ where: { tokenHash } });
      if (!row || row.lastUsedAt < cutoff(now)) return false;
      // メールの確認は、発行するときのログインで済んでいる。ここで見るのは、いまも許可されているか
      if (!getAllowedEmail({ email: row.email, email_confirmed_at: "confirmed" }, allowList)) return false;
      if (now.getTime() - row.lastUsedAt.getTime() > DAY_MS) {
        // 同時に無効にされていても失敗しないように updateMany にする
        await prisma.widgetToken.updateMany({ where: { tokenHash }, data: { lastUsedAt: now } });
      }
      return true;
    },

    async revoke(authorization: string | null): Promise<void> {
      const tokenHash = hashFrom(authorization);
      if (tokenHash) await prisma.widgetToken.deleteMany({ where: { tokenHash } });
    },
  };
}
