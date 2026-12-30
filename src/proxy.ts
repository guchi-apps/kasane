import { NextResponse, type NextRequest } from "next/server";
import { getAllowedEmail, isRetryableAuthError } from "@/lib/auth-rules";
import { DEV_LOGIN_COOKIE_NAME, verifyDevLoginCookie } from "@/lib/dev-login";
import { getRequestOrigin } from "@/lib/request-origin";
import { updateSession } from "@/lib/supabase/middleware";

export default async function proxy(request: NextRequest) {
  if (verifyDevLoginCookie(request.cookies.get(DEV_LOGIN_COOKIE_NAME)?.value)) {
    return NextResponse.next();
  }

  const { response, user, error } = await updateSession(request);
  if (getAllowedEmail(user)) return response;

  const isApi = request.nextUrl.pathname.startsWith("/api/");
  let denied: NextResponse;
  if (isRetryableAuthError(error)) {
    // 画面の表示は通し、(app)/layout.tsx が同じ基準で判定して「確認できない」と表示する。
    // データは各ページが getCurrentUser() で確かめてから読む。Server Actionの呼び出し（POST）は通さない。
    if (!isApi && request.method === "GET") return response;
    denied = NextResponse.json({ error: "auth_unavailable" }, { status: 503 });
  } else if (isApi) {
    denied = NextResponse.json({ error: "unauthorized" }, { status: 401 });
  } else {
    const loginUrl = new URL("/login", getRequestOrigin(request));
    const next = `${request.nextUrl.pathname}${request.nextUrl.search}`;
    if (next !== "/") loginUrl.searchParams.set("next", next);
    denied = NextResponse.redirect(loginUrl);
  }

  // セッション更新が書いたCookie（失効したトークンの削除を含む）を載せ替える。落とすと無効な
  // Cookieがブラウザに残り、リクエストのたびに更新の失敗を繰り返す。
  response.cookies.getAll().forEach((cookie) => denied.cookies.set(cookie));
  return denied;
}

export const config = {
  // **既定で全経路を保護し、ログイン前に要るものだけを除外する。** 画面やAPIを足したときに
  // （api/printer/state・api/printer/command・api/slicer・api/internal/printer・api/aide-data はサーバー間の口、
  // api/widget/status はiOSのウィジェットの口で、ルート側が専用のトークンを確かめる）
  // 保護を付け忘れないため。public/ へファイルを足してログイン前に配るなら、ここへも足す。
  matcher: [
    "/((?!_next/static/|_next/image$|login$|auth/(?:signin|callback|signout)$|api/app-version$|api/printer/state$|api/printer/command/claim$|api/printer/command/[0-9]+/(?:go|file|result)$|api/slicer/claim$|api/slicer/jobs/[0-9]+/(?:source|progress|result)$|api/internal/printer$|api/aide-data/(?:catalog|query)$|api/widget/status$|api/dev/login$|manifest\\.webmanifest$|sw\\.js$|favicon\\.ico$|sekiso-icon\\.svg$|sekiso-icon-192\\.png$|sekiso-icon-512\\.png$|sekiso-apple-icon\\.png$).*)",
  ],
};
