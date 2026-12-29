// 指示の結果の報告。
import { NextResponse, type NextRequest } from "next/server";
import { cleanText } from "@/lib/filament/calc";
import { rejectCommandRequest } from "@/lib/printer/command-auth";
import { commandStore } from "@/lib/printer/server";

export async function POST(request: NextRequest, { params }: RouteContext<"/api/printer/command/[id]/result">) {
  const rejected = rejectCommandRequest(request);
  if (rejected) return rejected;
  await commandStore.markSeen();
  const id = Number((await params).id);
  const body = (await request.json().catch(() => null)) as { result?: unknown; message?: unknown } | null;
  const result = body?.result;
  if (!Number.isSafeInteger(id) || (result !== "sent" && result !== "failed" && result !== "unknown")) {
    return NextResponse.json({ error: "invalid" }, { status: 422 });
  }
  const saved = await commandStore.result(id, result, cleanText(body?.message, 200) || null);
  return NextResponse.json({ status: saved ? "ok" : "ignored" });
}
