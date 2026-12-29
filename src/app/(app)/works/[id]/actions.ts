"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseWorkFields, WorkError } from "@/lib/works/catalog";
import { mergeWorks } from "@/lib/works/merge";
import { addToSet, removeFromSet } from "@/lib/works/sets";
import { isOutcome, parsePrintDate, printDateColumns, ResultError } from "@/lib/results/results";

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

export async function addParts(workId: number, previous: ActionState, form: FormData) {
  return run(previous, async () => {
    const ids = form.getAll("partId").map(Number);
    await addToSet(prisma, workId, ids.filter((id) => Number.isSafeInteger(id) && id > 0));
  });
}

export async function removePart(partId: number, previous: ActionState) {
  return run(previous, () => removeFromSet(prisma, partId));
}

/** プリンターが記録しなかった印刷を手で登録する。写真は、返した記録へ画面から送る。フィラメントは引かない */
export async function registerPrint(workId: number, form: FormData): Promise<{ error: string } | { printId: number }> {
  try {
    const current = await getCurrentUser();
    if (current.status !== "authenticated") {
      return { error: "ログイン状態を確認できません。画面を読み込み直してください" };
    }
    const now = new Date();
    const date = parsePrintDate(form.get("date"), now);
    const outcome = form.get("outcome");
    const memo = String(form.get("memo") ?? "").trim();
    if (memo.length > 5000) return { error: "メモは5000文字までです" };
    const fileId = Number(form.get("fileId"));
    const file = Number.isSafeInteger(fileId)
      ? await prisma.workFile.findFirst({ where: { id: fileId, workId }, select: { work: { select: { name: true } } } })
      : null;
    if (!file) return { error: "ファイルが見つかりません。画面を読み込み直してください" };

    const [print] = await prisma.$transaction([
      prisma.print.create({
        data: {
          jobName: file.work.name,
          status: "finished",
          ...printDateColumns(date, now),
          fileId,
          manual: true,
          outcome: isOutcome(outcome) ? outcome : null,
          resultMemo: memo || null,
        },
        select: { id: true },
      }),
      prisma.work.updateMany({ where: { id: workId, printed: false }, data: { printed: true } }),
    ]);
    revalidatePath("/", "layout");
    return { printId: print.id };
  } catch (error) {
    if (error instanceof ResultError) return { error: error.message };
    console.error("印刷の登録に失敗しました", error);
    return { error: "登録できませんでした。画面を読み込み直してください" };
  }
}
