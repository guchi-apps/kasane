import { cookies } from "next/headers";
import { cache } from "react";
import { getAllowedEmail, isRetryableAuthError } from "@/lib/auth-rules";
import { DEV_LOGIN_COOKIE_NAME, verifyDevLoginCookie } from "@/lib/dev-login";
import { createClient } from "@/lib/supabase/server";

export type CurrentUserResult =
  | { status: "authenticated"; email: string }
  | { status: "unauthenticated" }
  | { status: "unavailable" };

/**
 * ログイン中の利用者。許可していないアカウントは未ログインと同じに扱う。
 *
 * レイアウトとページは別々に描画されるため、データを扱うページはそれぞれこれで確かめる。
 * `cache` により、同じリクエスト内では判定は1回で、結果も食い違わない。
 */
export const getCurrentUser = cache(async (): Promise<CurrentUserResult> => {
  const cookieStore = await cookies();
  const devEmail = verifyDevLoginCookie(cookieStore.get(DEV_LOGIN_COOKIE_NAME)?.value);
  if (devEmail) return { status: "authenticated", email: devEmail };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (isRetryableAuthError(error)) return { status: "unavailable" };

  const email = getAllowedEmail(data.user);
  return email ? { status: "authenticated", email } : { status: "unauthenticated" };
});
