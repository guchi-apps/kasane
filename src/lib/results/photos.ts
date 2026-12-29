/** 写真の保存。DBテストから直接読めるように、`@/` の別名と `lib/db.ts` は使わない。 */
import type { PrismaClient } from "@prisma/client";
import { withRowLock } from "../db-lock.ts";
import { MAX_PHOTOS_PER_PRINT, MAX_TOTAL_PHOTO_BYTES } from "./results.ts";

/** 合計の上限は全部の印刷にまたがるので、印刷ごとではなく全体で1本ずつにする */
const LOCK_KEY = "print_photos_lock";

export type AddPhotoResult = "saved" | "not_found" | "print_full" | "total_full";

/** 上限の確認から保存までを1つの排他区間で行う。同時に送られても上限を超えない。 */
export function addPhoto(
  prisma: PrismaClient,
  printId: number,
  data: Uint8Array<ArrayBuffer>,
  maxTotalBytes = MAX_TOTAL_PHOTO_BYTES,
): Promise<AddPhotoResult> {
  return withRowLock(prisma, LOCK_KEY, async (tx) => {
    const print = await tx.print.findUnique({
      where: { id: printId },
      select: { _count: { select: { photos: true } } },
    });
    if (!print) return "not_found";
    if (print._count.photos >= MAX_PHOTOS_PER_PRINT) return "print_full";
    const total = await tx.printPhoto.aggregate({ _sum: { size: true } });
    if ((total._sum.size ?? 0) + data.length > maxTotalBytes) return "total_full";
    await tx.printPhoto.create({ data: { printId, data, size: data.length } });
    return "saved";
  });
}
