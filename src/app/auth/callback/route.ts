import { NextResponse } from "next/server";
import { getAllowedEmail } from "@/lib/auth-rules";
import { signOutThisApp } from "@/lib/auth-signout";
import { getRequestOrigin, safeNextPath } from "@/lib/request-origin";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const origin = getRequestOrigin(request);
  const params = new URL(request.url).searchParams;
  const code = params.get("code");
  if (!code) {
    return NextResponse.redirect(`${origin}/login?error=signin_failed`);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(`${origin}/login?error=signin_failed`);
  }
  if (!getAllowedEmail(data.user)) {
    // 破棄するのはこのアプリのセッションだけ。共有Supabaseのユーザーは他アプリも使うので消さない。
    await signOutThisApp(supabase);
    return NextResponse.redirect(`${origin}/login?error=not_allowed`);
  }
  return NextResponse.redirect(`${origin}${safeNextPath(params.get("next"))}`);
}
