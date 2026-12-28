// 認証の判定だけを集めた、Next.jsにもSDKにも依存しない関数。proxy.ts・ページ・Route Handlerの
// すべてが同じ基準で判定する。

type AuthUser = { email?: string; email_confirmed_at?: string };

/**
 * 利用を許可したGoogleアカウントならメールアドレスを、そうでなければnullを返す。
 * `ALLOWED_GOOGLE_EMAILS` が未設定なら全員を拒否する。
 */
export function getAllowedEmail(
  user: AuthUser | null | undefined,
  allowList = process.env.ALLOWED_GOOGLE_EMAILS,
): string | null {
  // 共有Supabaseプロジェクトには他の経路で作られた未確認メールのユーザーがいうるため、確認済みに限る。
  if (!user?.email || !user.email_confirmed_at) return null;
  const allowed = (allowList ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(user.email.toLowerCase()) ? user.email : null;
}

/**
 * 通信不達とレート制限は「未ログイン」ではなく「今は確認できない」。区別しないと、電波の悪い
 * 場所で開いただけの利用者がログイン画面へ差し戻される。
 */
export function isRetryableAuthError(error: { name?: string; status?: number } | null): boolean {
  if (!error) return false;
  return error.name === "AuthRetryableFetchError" || error.status === 429;
}
