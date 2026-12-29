"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { printerStore } from "@/lib/printer/server";

/** 完了・停止の表示を「取り出した」で片付ける。Server Actionは直接呼べるのでログインを確かめる */
export async function acknowledgePrint(): Promise<void> {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return;
  await printerStore.acknowledge();
  revalidatePath("/");
}

/** 印刷の記録に結び付けるファイルを変える。`fileId` の null は解除。保存できなければ投げる */
export async function setPrintFile(printId: number, fileId: number | null): Promise<void> {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") throw new Error("unauthorized");
  const isId = (value: unknown) => Number.isSafeInteger(value) && (value as number) > 0;
  if (!isId(printId) || (fileId !== null && !isId(fileId))) throw new Error("invalid_id");
  const saved = await printerStore.setFile(printId, fileId);
  // 保存できないときも、消えたファイルを候補から外すために読み直す
  revalidatePath("/");
  if (!saved) throw new Error("not_found");
}
