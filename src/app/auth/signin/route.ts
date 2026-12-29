import { NextResponse } from "next/server";
import { isNativeAppRequest, NATIVE_AUTH_REDIRECT } from "@/lib/auth-native";
import { getRequestOrigin, safeNextPath } from "@/lib/request-origin";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const origin = getRequestOrigin(request);
  const next = safeNextPath(new URL(request.url).searchParams.get("next"));
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      // iOSアプリには固定の戻り先を返す。許可リストはクエリまで一致を見るので、next はアプリが持つ
      redirectTo: isNativeAppRequest(request.headers.get("user-agent"))
        ? NATIVE_AUTH_REDIRECT
        : `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
      skipBrowserRedirect: true,
    },
  });

  if (error || !data.url) {
    return NextResponse.redirect(`${origin}/login?error=signin_failed`);
  }
  return NextResponse.redirect(data.url);
}
