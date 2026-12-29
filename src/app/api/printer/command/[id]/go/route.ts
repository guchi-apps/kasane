// 開始を送る直前の確認。
import { NextResponse, type NextRequest } from "next/server";
import { rejectCommandRequest } from "@/lib/printer/command-auth";
import { commandStore } from "@/lib/printer/server";

export async function POST(request: NextRequest, { params }: RouteContext<"/api/printer/command/[id]/go">) {
  const rejected = rejectCommandRequest(request);
  if (rejected) return rejected;
  await commandStore.markSeen();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(await commandStore.go(id));
}
