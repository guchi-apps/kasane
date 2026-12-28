/** 収集の受け口の認証。専用のトークン（`PRINTER_INGEST_TOKEN`）を Bearer で受ける。 */
import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string) => createHash("sha256").update(value).digest();

export type TokenCheck = "ok" | "unconfigured" | "unauthorized";

export function checkIngestToken(authorization: string | null, expected: string | undefined): TokenCheck {
  // 未設定なら全員を断る
  if (!expected) return "unconfigured";
  const given = authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : "";
  return given && timingSafeEqual(digest(given), digest(expected)) ? "ok" : "unauthorized";
}
