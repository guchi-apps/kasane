"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { runImport } from "@/lib/drive/run-import";
import { pushService } from "@/lib/push/server";

export async function importFromDrive() {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return;
  await runImport(prisma);
  // 作品一覧と設定の両方から呼ぶので、全体を描き直す
  revalidatePath("/", "layout");
}

/** 登録したすべての端末へ試しに送り、結果の文面を返す */
export async function sendTestNotice(): Promise<string> {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return "ログイン状態を確認できません。画面を読み込み直してください";
  const { sent } = await pushService.broadcast({
    title: "通知のテスト",
    body: "印刷が終わると、このように届きます",
    path: "/settings",
    tag: "test",
  });
  return sent > 0 ? `${sent}台に送りました` : "送れませんでした。この端末の登録をやり直してください";
}
