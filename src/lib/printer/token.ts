/** サーバー間の受け口の認証。収集（`PRINTER_INGEST_TOKEN`）とAIDEの読み取り（`AIDE_DATA_TOKEN`）を Bearer で受ける。 */
import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string) => createHash("sha256").update(value).digest();

export type TokenCheck = "ok" | "unconfigured" | "unauthorized";

export function checkBearerToken(authorization: string | null, expected: string | undefined): TokenCheck {
  // 未設定なら全員を断る
  if (!expected) return "unconfigured";
  const given = authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : "";
  return given && timingSafeEqual(digest(given), digest(expected)) ? "ok" : "unauthorized";
}
