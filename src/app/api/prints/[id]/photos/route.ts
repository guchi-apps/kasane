import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { stripJpegMetadata } from "@/lib/results/jpeg";
import { addPhoto } from "@/lib/results/photos";
import { MAX_PHOTO_BYTES, MAX_PHOTOS_PER_PRINT } from "@/lib/results/results";

const fail = (status: number, message: string) => NextResponse.json({ message }, { status });

/** 端末で縮小したJPEGを1枚受け取る。 */
export async function POST(request: NextRequest, { params }: RouteContext<"/api/prints/[id]/photos">) {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return fail(401, "ログイン状態を確認できません");
  // image/jpeg は別サイトから事前確認なしには送れない
  if (request.headers.get("content-type") !== "image/jpeg") return fail(415, "写真の形式が違います");
  if (Number(request.headers.get("content-length") ?? Infinity) > MAX_PHOTO_BYTES) {
    return fail(413, "写真が大きすぎます");
  }
  const received = new Uint8Array(await request.arrayBuffer());
  const data = received.length <= MAX_PHOTO_BYTES ? stripJpegMetadata(received) : null;
  if (!data) return fail(400, "写真を読み取れませんでした");

  const printId = Number((await params).id);
  const result = Number.isSafeInteger(printId) ? await addPhoto(prisma, printId, data) : "not_found";
  if (result === "not_found") return fail(404, "印刷の記録が見つかりません");
  if (result === "print_full") return fail(409, `写真は${MAX_PHOTOS_PER_PRINT}枚までです`);
  if (result === "total_full") return fail(409, "写真の保存容量がいっぱいです。要らない写真を削除してください");
  return new Response(null, { status: 204 });
}
