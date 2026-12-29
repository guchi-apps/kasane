import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function GET(_request: NextRequest, { params }: RouteContext<"/api/photos/[id]">) {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = Number((await params).id);
  const photo = Number.isSafeInteger(id) ? await prisma.printPhoto.findUnique({ where: { id } }) : null;
  if (!photo) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return new Response(photo.data, {
    headers: {
      "content-type": "image/jpeg",
      "x-content-type-options": "nosniff",
      // 写真は差し替えないので、同じURLの中身は変わらない
      "cache-control": "private, max-age=604800, immutable",
    },
  });
}
