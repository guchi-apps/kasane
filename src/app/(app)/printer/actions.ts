"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { CommandError } from "@/lib/printer/command-store";
import { commandStore, printerStore } from "@/lib/printer/server";
import { loadPrintTarget, printSource } from "@/lib/slice/target";
import { PrintInfoError } from "@/lib/works/print-info";

/** 完了・停止の表示を「取り出した」で片付ける。Server Actionは直接呼べるのでログインを確かめる */
export async function acknowledgePrint(): Promise<void> {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return;
  await printerStore.acknowledge();
  revalidatePath("/", "layout");
}

/** 印刷の記録に結び付けるファイルを変える。`fileId` の null は解除。保存できなければ投げる */
export async function setPrintFile(printId: number, fileId: number | null): Promise<void> {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") throw new Error("unauthorized");
  const isId = (value: unknown) => Number.isSafeInteger(value) && (value as number) > 0;
  if (!isId(printId) || (fileId !== null && !isId(fileId))) throw new Error("invalid_id");
  const saved = await printerStore.setFile(printId, fileId);
  // 保存できないときも、消えたファイルを候補から外すために読み直す
  revalidatePath("/", "layout");
  if (!saved) throw new Error("not_found");
}

const failureMessage = (error: unknown) => {
  if (error instanceof CommandError || error instanceof PrintInfoError) return error.message;
  console.error("印刷の指示を出せませんでした", error);
  return "指示を出せませんでした。画面を読み込み直してください";
};

async function requireUser() {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") {
    throw new CommandError("ログイン状態を確認できません。画面を読み込み直してください");
  }
}

/** 印刷の開始を指示する。成功したらプリンターの画面へ移る */
export async function startPrint(fileId: number, _previous: string | null, form: FormData): Promise<string | null> {
  try {
    await requireUser();
    // 画面の表示に頼らず、ここでも確かめる
    if (form.get("plateEmpty") !== "on") return "プレートが空であることを確かめて、チェックしてください";
    const file = Number.isSafeInteger(fileId)
      ? await prisma.workFile.findFirst({ where: { id: fileId, present: true }, include: { slice: true } })
      : null;
    const source = file && printSource(file);
    if (!file || !source) return "印刷できるファイルが見つかりません。スライスし直してください";
    const info = await loadPrintTarget(file, source);
    // 確認画面を開いたあとに中身が変わっていたら、見ていない内容は印刷しない
    if (form.get("md5") !== info.md5) return "ファイルが変わりました。内容を確かめ直してください";
    await commandStore.createStart(
      {
        fileId,
        sliceDriveFileId: source.slice?.driveFileId ?? null,
        jobName: source.jobName,
        md5: info.md5,
        size: BigInt(info.size),
        material: info.filamentType,
      },
      Number(form.get("lastPrint") ?? NaN),
    );
  } catch (error) {
    return failureMessage(error);
  }
  revalidatePath("/", "layout");
  redirect("/printer");
}

/** `printKey` は、確認を出したときに動いていた印刷の番号 */
export async function stopPrint(printKey: string | null): Promise<string | null> {
  try {
    await requireUser();
    await commandStore.createStop(printKey);
  } catch (error) {
    // 印刷が変わっていたら、いまの印刷でやり直せるように画面も新しくする
    revalidatePath("/", "layout");
    return failureMessage(error);
  }
  revalidatePath("/", "layout");
  return null;
}

/** 開始する前の指示を取り消す */
export async function cancelPrintCommand(id: number): Promise<string | null> {
  try {
    await requireUser();
    if (!Number.isSafeInteger(id) || !(await commandStore.cancel(id))) {
      return "もう取り消せません。印刷が始まったら「印刷を止める」を使ってください";
    }
  } catch (error) {
    return failureMessage(error);
  }
  revalidatePath("/", "layout");
  return null;
}

export async function dismissPrintCommand(id: number): Promise<string | null> {
  try {
    await requireUser();
    if (Number.isSafeInteger(id)) await commandStore.dismiss(id);
  } catch (error) {
    return failureMessage(error);
  }
  revalidatePath("/", "layout");
  return null;
}
