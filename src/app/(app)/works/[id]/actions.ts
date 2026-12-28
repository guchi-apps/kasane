"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseWorkFields, WorkError } from "@/lib/works/catalog";
import { mergeWorks } from "@/lib/works/merge";

export type ActionState = { error: string | null; done: number };

// Server Actionは画面を通さず直接呼べるので、ここでもログインを確かめる
async function run(previous: ActionState, task: () => Promise<void>): Promise<ActionState> {
  try {
    const current = await getCurrentUser();
    if (current.status !== "authenticated") {
      throw new WorkError("ログイン状態を確認できません。画面を読み込み直してください");
    }
    await task();
  } catch (error) {
    if (!(error instanceof WorkError)) console.error("作品の保存に失敗しました", error);
    const message = error instanceof WorkError ? error.message : "保存できませんでした。画面を読み込み直してください";
    return { error: message, done: previous.done };
  }
  revalidatePath("/", "layout");
  return { error: null, done: previous.done + 1 };
}

export async function updateWork(workId: number, previous: ActionState, form: FormData) {
  return run(previous, async () => {
    const fields = parseWorkFields((key) => form.get(key));
    const work = await prisma.work.findUnique({ where: { id: workId } });
    if (!work) throw new WorkError("作品が見つかりません。画面を読み込み直してください");
    await prisma.work.update({
      where: { id: workId },
      data: {
        ...fields,
        // 直した項目は、次の取り込みで上書きさせない
        nameEdited: work.nameEdited || fields.name !== work.name,
        categoryEdited: work.categoryEdited || fields.category !== work.category,
      },
    });
  });
}

export async function mergeWork(targetId: number, previous: ActionState, form: FormData) {
  return run(previous, async () => {
    const sourceId = Number(form.get("sourceId"));
    if (!Number.isSafeInteger(sourceId) || sourceId <= 0) throw new WorkError("統合する作品を選んでください");
    await mergeWorks(prisma, targetId, sourceId);
  });
}
