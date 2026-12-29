"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseFit, parsePrintDate, printDateColumns, parseResult, ResultError, SKIPPED } from "@/lib/results/results";

export type ActionState = { error: string | null; done: number };

// Server Actionは画面を通さず直接呼べるので、ここでもログインを確かめる
async function run(previous: ActionState, task: () => Promise<{ count: number } | void>): Promise<ActionState> {
  try {
    const current = await getCurrentUser();
    if (current.status !== "authenticated") {
      throw new ResultError("ログイン状態を確認できません。画面を読み込み直してください");
    }
    const result = await task();
    if (result?.count === 0) throw new ResultError("印刷の記録が見つかりません。画面を読み込み直してください");
  } catch (error) {
    if (!(error instanceof ResultError)) console.error("印刷の結果の保存に失敗しました", error);
    const message = error instanceof ResultError ? error.message : "保存できませんでした。画面を読み込み直してください";
    return { error: message, done: previous.done };
  }
  revalidatePath("/", "layout");
  return { error: null, done: previous.done + 1 };
}

export async function saveResult(printId: number, previous: ActionState, form: FormData) {
  return run(previous, async () =>
    prisma.print.updateMany({ where: { id: printId }, data: parseResult((key) => form.get(key)) }),
  );
}

/** 未記入の一覧から外す。出来を記録済みの印刷には何もしない */
export async function skipResult(printId: number, previous: ActionState) {
  return run(previous, async () => {
    await prisma.print.updateMany({ where: { id: printId, outcome: null }, data: { outcome: SKIPPED } });
  });
}

export async function addFit(printId: number, previous: ActionState, form: FormData) {
  return run(previous, async () => {
    const fit = parseFit((key) => form.get(key));
    if (!(await prisma.print.findUnique({ where: { id: printId }, select: { id: true } }))) return { count: 0 };
    await prisma.printFit.create({ data: { ...fit, printId } });
  });
}

export async function deleteFit(fitId: number, previous: ActionState) {
  return run(previous, async () => {
    await prisma.printFit.deleteMany({ where: { id: fitId } });
  });
}

export async function deletePhoto(photoId: number, previous: ActionState) {
  return run(previous, async () => {
    await prisma.printPhoto.deleteMany({ where: { id: photoId } });
  });
}

// 日付の変更と削除は、手で登録した記録だけ。プリンターの記録は差し引きと結び付いている
export async function updatePrintDate(printId: number, previous: ActionState, form: FormData) {
  return run(previous, async () => {
    const now = new Date();
    const date = parsePrintDate(form.get("date"), now);
    return prisma.print.updateMany({ where: { id: printId, manual: true }, data: printDateColumns(date, now) });
  });
}

export async function deleteManualPrint(printId: number, previous: ActionState) {
  let next = "/";
  const state = await run(previous, async () => {
    const print = await prisma.print.findFirst({
      where: { id: printId, manual: true },
      select: { file: { select: { workId: true } } },
    });
    if (!print) return { count: 0 };
    if (print.file) next = `/works/${print.file.workId}`;
    return prisma.print.deleteMany({ where: { id: printId, manual: true } });
  });
  // redirect() は例外で抜けるので、run() の外で呼ぶ
  if (!state.error) redirect(next);
  return state;
}
