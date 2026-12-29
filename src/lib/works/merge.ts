import type { PrismaClient } from "@prisma/client";
import { mergeFields, WorkError } from "./catalog.ts";
import { mergeKeep } from "./keep.ts";
import { dissolveLonely } from "./sets.ts";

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
    // 別々のセットに入っていた場合は、1つのセットにまとめる
    const setKey = target.setKey ?? source.setKey;
    if (target.setKey !== null && source.setKey !== null && target.setKey !== source.setKey) {
      await tx.work.updateMany({ where: { setKey: source.setKey }, data: { setKey } });
    }
    await tx.workFile.updateMany({ where: { workId: sourceId }, data: { workId: targetId } });
    await tx.work.update({
      where: { id: targetId },
      // 移したファイルの名前に引きずられて、次の取り込みで作品名・分類が変わらないようにする
      data: {
        ...mergeFields(target, source),
        keep: mergeKeep(target.keep, source.keep),
        setKey,
        nameEdited: true,
        categoryEdited: true,
      },
    });
    await tx.work.delete({ where: { id: sourceId } });
    if (setKey !== null) await dissolveLonely(tx, setKey);
  });
}
