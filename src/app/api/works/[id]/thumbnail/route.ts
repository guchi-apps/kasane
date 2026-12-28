import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pickThumbnailSource, sourceKeyOf } from "@/lib/works/catalog";
import { ensureThumbnail, saveThumbnail } from "@/lib/works/thumbnail";

const MAX_UPLOAD = 512 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const fail = (status: number, error: string) =>
  NextResponse.json({ error }, { status, headers: { "cache-control": "no-store" } });

async function findFiles(rawId: string) {
  const id = Number(rawId);
  if (!Number.isSafeInteger(id)) return null;
  const work = await prisma.work.findUnique({ where: { id }, include: { files: true } });
  return work && { id, files: work.files };
}

export async function GET(_request: NextRequest, { params }: RouteContext<"/api/works/[id]/thumbnail">) {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return fail(401, "unauthorized");
  const work = await findFiles((await params).id);
  const image = work && (await ensureThumbnail(work.id, work.files));
  if (!image) return fail(404, "not_found");
  return new Response(new Uint8Array(image), {
    // URLに元ファイルと保存時刻の印（?v=）が付くので、長めに持ってよい
    headers: { "content-type": "image/png", "cache-control": "private, max-age=86400" },
  });
}

/** 詳細画面がブラウザで描いた画像を受け取る。3MFの中に画像があるときは、そちらを残す。 */
export async function POST(request: NextRequest, { params }: RouteContext<"/api/works/[id]/thumbnail">) {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return fail(401, "unauthorized");
  // image/png は別サイトから事前確認なしには送れない
  if (request.headers.get("content-type") !== "image/png") return fail(415, "unsupported_type");
  if (Number(request.headers.get("content-length") ?? Infinity) > MAX_UPLOAD) return fail(413, "too_large");
  const data = new Uint8Array(await request.arrayBuffer());
  if (data.length > MAX_UPLOAD || PNG_SIGNATURE.some((byte, i) => data[i] !== byte)) {
    return fail(400, "invalid_image");
  }
  const work = await findFiles((await params).id);
  const source = work && pickThumbnailSource(work.files);
  if (!work || !source) return fail(404, "not_found");
  if (!(await ensureThumbnail(work.id, work.files))) {
    await saveThumbnail(work.id, sourceKeyOf(source), data);
  }
  return new Response(null, { status: 204 });
}
