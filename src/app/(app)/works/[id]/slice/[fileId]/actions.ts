"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { buildViews } from "@/lib/filament/calc";
import { filamentStore } from "@/lib/filament/server";
import { sliceStore } from "@/lib/slice/server";
import { parseSliceOptions } from "@/lib/slice/slice";
import { SliceError } from "@/lib/slice/store";

/** スライスを依頼する。素材は使用中のスプールに合わせる */
export async function requestSlice(
  workId: number,
  fileId: number,
  _previous: string | null,
  form: FormData,
): Promise<string | null> {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return "ログイン状態を確認できません。画面を読み込み直してください";
  const options = parseSliceOptions(form);
  if (typeof options === "string") return options;
  if (!Number.isSafeInteger(workId) || !Number.isSafeInteger(fileId)) return "このファイルはスライスできません";
  try {
    const spool = buildViews(await filamentStore.read()).find((item) => item.active);
    await sliceStore.request(fileId, options, spool?.material ?? null);
  } catch (error) {
    if (error instanceof SliceError) return error.message;
    console.error("スライスを依頼できませんでした", error);
    return "依頼できませんでした。画面を読み込み直してください";
  }
  revalidatePath(`/works/${workId}/slice/${fileId}`);
  return null;
}
