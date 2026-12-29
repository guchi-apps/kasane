"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { keepOf, type Keep } from "@/lib/works/keep";

/** 作品の仕分けを変える。null は未整理。失敗したときだけ、画面に出す文言を返す */
export async function setKeep(workId: number, value: Keep | null): Promise<string | null> {
  try {
    // Server Actionは画面を通さず直接呼べるので、ここでもログインを確かめる
    const current = await getCurrentUser();
    if (current.status !== "authenticated") {
      return "ログイン状態を確認できません。画面を読み込み直してください";
    }
    const keep = keepOf(value);
    if (!Number.isSafeInteger(workId) || keep !== value) return "仕分けを変えられませんでした";
    const { count } = await prisma.work.updateMany({ where: { id: workId }, data: { keep } });
    if (count === 0) return "作品が見つかりません。画面を読み込み直してください";
  } catch (error) {
    console.error("仕分けの保存に失敗しました", error);
    return "保存できませんでした。もう一度押してください";
  }
  revalidatePath("/", "layout");
  return null;
}
