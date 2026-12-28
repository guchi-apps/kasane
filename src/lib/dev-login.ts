import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * 開発・CI専用のログイン導線。GUIの無いホストではGoogleの同意画面を通れないため、ここから入る。
 *
 * 本番で有効にならないよう `NODE_ENV` とシークレットの有無で二重に塞ぐ。片方だけ緩めないこと。
 */
export const DEV_LOGIN_COOKIE_NAME = "ci_login_bypass";
const DEV_LOGIN_EMAIL = "dev-login@kasane.local";

function getSecret(): string | null {
  if (process.env.NODE_ENV === "production") return null;
  return process.env.CI_LOGIN_BYPASS_SECRET || null;
}

export function isDevLoginEnabled(): boolean {
  return getSecret() !== null;
}

/** 開発用ログインのCookieの値。無効な環境ではnull。 */
export function devLoginCookieValue(): string | null {
  const secret = getSecret();
  return secret ? createHmac("sha256", secret).update(DEV_LOGIN_EMAIL).digest("hex") : null;
}

/** Cookieが正しければダミーユーザーのメールアドレスを、そうでなければnullを返す。 */
export function verifyDevLoginCookie(cookieValue: string | undefined): string | null {
  const expectedValue = devLoginCookieValue();
  if (!expectedValue || !cookieValue) return null;
  const expected = Buffer.from(expectedValue);
  const actual = Buffer.from(cookieValue);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return DEV_LOGIN_EMAIL;
}
