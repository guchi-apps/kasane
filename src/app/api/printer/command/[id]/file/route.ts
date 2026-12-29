// 受け取った開始の指示に紐づくファイルだけを返す。ドライブの応答はメモリに溜めずに流す。
import { NextResponse, type NextRequest } from "next/server";
import { rejectCommandRequest } from "@/lib/printer/command-auth";
import { commandStore } from "@/lib/printer/server";
import { fileReaderFor, resetFileReader } from "@/lib/works/source";

export async function GET(request: NextRequest, { params }: RouteContext<"/api/printer/command/[id]/file">) {
  const rejected = rejectCommandRequest(request);
  if (rejected) return rejected;
  await commandStore.markSeen();
  const id = Number((await params).id);
  const command = Number.isSafeInteger(id) ? await commandStore.fileOf(id) : null;
  if (!command?.file?.present) return NextResponse.json({ error: "not_found" }, { status: 404 });
  try {
    // スライス結果を送る指示は、記録を結ぶ元ファイルではなく結果の中身を返す
    const content = command.sliceDriveFileId
      ? { driveFileId: command.sliceDriveFileId, type: "3mf" }
      : command.file;
    const { reader } = fileReaderFor(content);
    const upstream = await reader.download(content.driveFileId, request.signal);
    return new Response(upstream.body, {
      headers: { "content-type": "application/octet-stream", "cache-control": "no-store" },
    });
  } catch (error) {
    console.error(`[command] ファイルの読み取りに失敗しました (${error instanceof Error ? error.name : "unknown"})`);
    resetFileReader();
    return NextResponse.json({ error: "drive_error" }, { status: 502 });
  }
}
