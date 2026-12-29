// iOSのウィジェットの読み取り口。`src/proxy.ts` のログインの確認から除外しているので、**鍵はここで確かめる。**
import { NextResponse } from "next/server";
import { printerStore } from "@/lib/printer/server";
import { widgetTokens } from "@/lib/widget/server";
import { buildWidgetStatus } from "@/lib/widget/status";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (!(await widgetTokens.verify(request.headers.get("authorization")))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers });
  }
  return NextResponse.json(buildWidgetStatus(await printerStore.read(), new Date()), { headers });
}

/** 渡された鍵そのものを無効にする（ログアウトしたとき） */
export async function DELETE(request: Request) {
  await widgetTokens.revoke(request.headers.get("authorization"));
  return new Response(null, { status: 204 });
}
