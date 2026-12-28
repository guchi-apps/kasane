import { NextResponse } from "next/server";
import { DEV_LOGIN_COOKIE_NAME, devLoginCookieValue } from "@/lib/dev-login";
import { getRequestOrigin, safeNextPath } from "@/lib/request-origin";

/** 開発・CI専用のログイン（src/lib/dev-login.ts）。本番とシークレット未設定では404を返す。 */
export async function POST(request: Request) {
  const value = devLoginCookieValue();
  if (!value) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const next = safeNextPath(new URL(request.url).searchParams.get("next"));
  const response = NextResponse.redirect(`${getRequestOrigin(request)}${next}`, 303);
  response.cookies.set(DEV_LOGIN_COOKIE_NAME, value, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
  return response;
}
