// 処理中の応答。subpcが、段階が変わったときと20秒ごとに呼ぶ。画面の進み具合と、途切れたことの判定に使う。
import { NextResponse, type NextRequest } from "next/server";
import { rejectSlicerRequest, sliceStore } from "@/lib/slice/server";
import { asSliceStage } from "@/lib/slice/slice";

export async function POST(request: NextRequest, { params }: RouteContext<"/api/slicer/jobs/[id]/progress">) {
  const rejected = rejectSlicerRequest(request);
  if (rejected) return rejected;
  const id = Number((await params).id);
  const body = (await request.json().catch(() => null)) as { attempt?: unknown; stage?: unknown } | null;
  const attempt = body?.attempt;
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(attempt)) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  return NextResponse.json({ ok: await sliceStore.progress(id, attempt as number, asSliceStage(body?.stage)) });
}
