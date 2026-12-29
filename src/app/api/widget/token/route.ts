// ウィジェットの鍵の発行。iOSアプリが、ログイン済みのWebViewの中から呼ぶ（ios/Sekiso/WidgetSession.swift）。
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { widgetTokens } from "@/lib/widget/server";

export async function POST() {
  const headers = { "Cache-Control": "no-store" };
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return NextResponse.json({ error: "unauthorized" }, { status: 401, headers });
  return NextResponse.json({ token: await widgetTokens.issue(current.email) }, { headers });
}
