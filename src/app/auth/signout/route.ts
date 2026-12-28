import { NextResponse } from "next/server";
import { signOutThisApp } from "@/lib/auth-signout";
import { DEV_LOGIN_COOKIE_NAME } from "@/lib/dev-login";
import { getRequestOrigin } from "@/lib/request-origin";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  await signOutThisApp(await createClient());
  // 303でないと、ブラウザは /login へもPOSTする。
  const response = NextResponse.redirect(`${getRequestOrigin(request)}/login`, 303);
  response.cookies.delete(DEV_LOGIN_COOKIE_NAME);
  return response;
}
