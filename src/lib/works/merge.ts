import type { PrismaClient } from "@prisma/client";
import { mergeFields, WorkError } from "./catalog.ts";

/** source の全ファイル（見つからないものを含む）を target へ移し、source を消す。元に戻せない。 */
export async function mergeWorks(prisma: PrismaClient, targetId: number, sourceId: number) {
  if (targetId === sourceId) throw new WorkError("同じ作品は統合できません");
  await prisma.$transaction(async (tx) => {
    const [target, source] = await Promise.all([
      tx.work.findUnique({ where: { id: targetId } }),
      tx.work.findUnique({ where: { id: sourceId } }),
    ]);
    if (!target || !source) {
      throw new WorkError("作品が見つかりません。画面を読み込み直してください");
    }
    await tx.workFile.updateMany({ where: { workId: sourceId }, data: { workId: targetId } });
    await tx.work.update({
      where: { id: targetId },
      // 移したファイルの名前に引きずられて、次の取り込みで作品名・分類が変わらないようにする
      data: { ...mergeFields(target, source), nameEdited: true, categoryEdited: true },
    });
    await tx.work.delete({ where: { id: sourceId } });
  });
}
