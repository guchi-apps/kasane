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
