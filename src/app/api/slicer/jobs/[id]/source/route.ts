// 受け取った依頼の元ファイルだけを返す。ドライブの応答はメモリに溜めずに流す。
import { NextResponse, type NextRequest } from "next/server";
import { rejectSlicerRequest, sliceStore } from "@/lib/slice/server";
import { fileReaderFor, resetFileReader } from "@/lib/works/source";

export async function GET(request: NextRequest, { params }: RouteContext<"/api/slicer/jobs/[id]/source">) {
  const rejected = rejectSlicerRequest(request);
  if (rejected) return rejected;
  const id = Number((await params).id);
  const attempt = Number(request.nextUrl.searchParams.get("attempt"));
  const slice =
    Number.isSafeInteger(id) && Number.isSafeInteger(attempt) ? await sliceStore.running(id, attempt) : null;
  if (!slice?.file.present) return NextResponse.json({ error: "not_found" }, { status: 404 });
  try {
    const { reader } = fileReaderFor(slice.file);
    const upstream = await reader.download(slice.file.driveFileId, request.signal);
    return new Response(upstream.body, {
      headers: { "content-type": "application/octet-stream", "cache-control": "no-store" },
    });
  } catch (error) {
    console.error(`[slice] ファイルの読み取りに失敗しました (${error instanceof Error ? error.name : "unknown"})`);
    resetFileReader();
    return NextResponse.json({ error: "drive_error" }, { status: 502 });
  }
}
