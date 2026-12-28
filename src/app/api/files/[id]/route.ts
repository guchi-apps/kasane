// 作品のファイルを返す（3D表示とダウンロードで共用）。ドライブの応答はメモリに溜めずに流す。
import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fileReaderFor, resetFileReader } from "@/lib/works/source";

const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

export async function GET(request: NextRequest, { params }: RouteContext<"/api/files/[id]">) {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return fail(401, "unauthorized");

  const id = Number((await params).id);
  const file = Number.isSafeInteger(id) ? await prisma.workFile.findUnique({ where: { id } }) : null;
  if (!file || !file.present) return fail(404, "not_found");

  const download = request.nextUrl.searchParams.has("download");
  const headers = new Headers({
    "content-type": "application/octet-stream",
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-cache",
  });
  if (file.md5) headers.set("etag", `"${file.md5}"`);
  if (download) {
    const name = file.path.split("/").at(-1) ?? "file";
    headers.set("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/'/g, "%27")}`);
  }
  if (file.md5 && request.headers.get("if-none-match") === `"${file.md5}"`) {
    return new Response(null, { status: 304, headers });
  }

  try {
    const { reader } = fileReaderFor(file);
    const upstream = await reader.download(file.driveFileId, request.signal);
    return new Response(upstream.body, { headers });
  } catch (error) {
    console.error(`[files] 読み取りに失敗しました (${error instanceof Error ? error.name : "unknown"})`);
    resetFileReader();
    return fail(502, "drive_error");
  }
}
