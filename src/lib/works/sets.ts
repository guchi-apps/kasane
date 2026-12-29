// 一緒に使う部品のセット。ファイルは移さず、作品の `setKey` をそろえて結ぶ。
import type { Prisma, PrismaClient } from "@prisma/client";
import { WorkError } from "./catalog.ts";

const RELOAD = "作品が見つかりません。画面を読み込み直してください";

/** 残りが1点になったセットは解消する。 */
export async function dissolveLonely(tx: Prisma.TransactionClient, setKey: number) {
  if ((await tx.work.count({ where: { setKey } })) < 2) {
    await tx.work.updateMany({ where: { setKey }, data: { setKey: null } });
  }
}

/** otherIds の作品を workId と同じセットにする。別々のセットどうしは黙って崩さず、断る。 */
export async function addToSet(prisma: PrismaClient, workId: number, otherIds: number[]) {
  const ids = [...new Set([workId, ...otherIds])];
  if (ids.length < 2) throw new WorkError("セットにする部品を選んでください");
  await prisma.$transaction(async (tx) => {
    const works = await tx.work.findMany({ where: { id: { in: ids } }, select: { setKey: true } });
    if (works.length !== ids.length) throw new WorkError(RELOAD);
    const keys = [...new Set(works.flatMap((work) => work.setKey ?? []))];
    if (keys.length > 1) {
      throw new WorkError("別のセットに入っている作品があります。先にそのセットから外してください");
    }
    const setKey = keys[0] ?? ((await tx.work.aggregate({ _max: { setKey: true } }))._max.setKey ?? 0) + 1;
    await tx.work.updateMany({ where: { id: { in: ids } }, data: { setKey } });
  });
}

export async function removeFromSet(prisma: PrismaClient, workId: number) {
  await prisma.$transaction(async (tx) => {
    const work = await tx.work.findUnique({ where: { id: workId }, select: { setKey: true } });
    if (!work) throw new WorkError(RELOAD);
    if (work.setKey === null) return;
    await tx.work.update({ where: { id: workId }, data: { setKey: null } });
    await dissolveLonely(tx, work.setKey);
  });
}
