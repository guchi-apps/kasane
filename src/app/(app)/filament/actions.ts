"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { isRecord, type FilamentDocument } from "@/lib/filament/calc";
import { applyImport, compareRemaining, parseImport, type ComparisonRow } from "@/lib/filament/import";
import * as ops from "@/lib/filament/ops";
import { filamentStore } from "@/lib/filament/server";

export type ActionResult = { error: string | null };

export type ImportResult =
  | { error: string }
  | { error: null; rows: ComparisonRow[]; skipped: number; imported: boolean };

// Server Actionは画面を通さず直接呼べるので、1つずつログインを確かめる
async function requireUser() {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") {
    throw new ops.FilamentError("ログイン状態を確認できません。画面を読み込み直してください");
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof ops.FilamentError) return error.message;
  console.error("フィラメントの保存に失敗しました", error);
  return "保存できませんでした。画面を読み込み直して確かめてください";
}

async function update(mutate: (document: FilamentDocument) => unknown): Promise<ActionResult> {
  try {
    await requireUser();
    await filamentStore.update(mutate);
  } catch (error) {
    return { error: errorMessage(error) };
  }
  revalidatePath("/filament");
  return { error: null };
}

const asFields = (value: unknown): ops.SpoolFields => (isRecord(value) ? value : {});

export async function addSpool(fields: ops.SpoolFields) {
  return update((document) => ops.addSpool(document, asFields(fields)));
}

export async function updateSpool(spoolId: string, fields: ops.SpoolFields) {
  return update((document) => ops.updateSpool(document, spoolId, asFields(fields)));
}

export async function deleteSpool(spoolId: string) {
  return update((document) => ops.deleteSpool(document, spoolId));
}

export async function setActiveSpool(spoolId: string | null) {
  return update((document) => ops.setActive(document, spoolId));
}

export async function recordWeighing(spoolId: string, grossG: number | string | null, date: string) {
  return update((document) => ops.recordWeighing(document, spoolId, grossG, date));
}

export async function removeWeighing(spoolId: string, weighingId: string) {
  return update((document) => ops.removeWeighing(document, spoolId, weighingId));
}

export async function recordUsage(spoolId: string, grams: number | string | null, date: string, note: string) {
  return update((document) => ops.recordUsage(document, spoolId, grams, date, note));
}

export async function removeUsage(spoolId: string, usageId: string) {
  return update((document) => ops.removeUsage(document, spoolId, usageId));
}

/** `commit` が false なら読むだけ。true なら取り込んでから、保存された内容を照合する。 */
export async function importFilament(data: string, kurashio: string, commit: boolean): Promise<ImportResult> {
  try {
    await requireUser();
    const { document, skipped } = parseImport(String(data));
    const response = String(kurashio).trim() || null;
    // 応答が読めないときは、取り込む前に断る
    let rows = compareRemaining(document, response);
    if (commit === true) {
      await filamentStore.update((target) => applyImport(target, document));
      const saved = await filamentStore.read();
      const ids = new Set(document.spools.map((spool) => spool.id));
      rows = compareRemaining({ ...saved, spools: saved.spools.filter((spool) => ids.has(spool.id)) }, response);
      revalidatePath("/filament");
    }
    return { error: null, rows, skipped, imported: commit === true };
  } catch (error) {
    return { error: errorMessage(error) };
  }
}
