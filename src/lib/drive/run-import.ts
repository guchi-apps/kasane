// 取り込みの実行。一覧の取得に失敗した回は、DBを何も変えない。
import type { PrismaClient } from "@prisma/client";
import { HIDDEN_KEEPS } from "../works/keep.ts";
import { createDriveSource, DriveError, readDriveConfig, type DriveSource } from "./client.ts";
import { planImport } from "./plan-import.ts";
import { hasPlateGcode, listZipEntries } from "./zip-entries.ts";

export const LAST_IMPORT_KEY = "drive_import";

export type ImportResult =
  | { ok: true; at: string; added: number; changed: number; missing: number }
  | { ok: false; at: string; error: string; lastOkAt?: string };

/** 3MFを順に読み、スライス済みかを返す。読めなかったものは null のままにして次の回でやり直す。 */
async function checkSliced(source: DriveSource, ids: string[], sizes: Map<string, number>) {
  const sliced = new Map<string, boolean | null>();
  for (const id of ids) {
    try {
      const names = await listZipEntries(sizes.get(id) ?? 0, (start, end) => source.read(id, start, end));
      sliced.set(id, hasPlateGcode(names));
    } catch {
      sliced.set(id, null);
    }
  }
  return sliced;
}

async function importOnce(prisma: PrismaClient, source: DriveSource): Promise<ImportResult> {
  const entries = await source.list();
  const [works, rows] = await Promise.all([prisma.work.findMany(), prisma.workFile.findMany()]);
  const files = rows.map((row) => ({ ...row, size: Number(row.size) }));
  const plan = planImport(works, files, entries);
  const sizes = new Map(entries.map((entry) => [entry.driveFileId, entry.size]));
  const sliced = await checkSliced(source, plan.sliceChecks, sizes);
  const slicedOf = (type: string, id: string) => (type === "3mf" ? (sliced.get(id) ?? null) : false);

  await prisma.$transaction(
    async (tx) => {
      const newWorkIds = new Map<string, number>();
      for (const { key, name, category } of plan.newWorks) {
        const work = await tx.work.create({ data: { name, category } });
        newWorkIds.set(key, work.id);
      }
      for (const { work, data } of plan.creates) {
        const workId = "id" in work ? work.id : newWorkIds.get(work.key)!;
        await tx.workFile.create({
          data: { ...data, workId, sliced: slicedOf(data.type, data.driveFileId) },
        });
      }
      for (const { id, data, contentChanged } of plan.updates) {
        const checked = contentChanged || sliced.has(data.driveFileId);
        await tx.workFile.update({
          where: { id },
          data: { ...data, ...(checked && { sliced: slicedOf(data.type, data.driveFileId) }) },
        });
      }
      // 中身は変わらず、前回読めなかった3MFだけが対象のもの
      const updated = new Set(plan.updates.map((update) => update.data.driveFileId));
      for (const [driveFileId, value] of sliced) {
        if (value !== null && !updated.has(driveFileId)) {
          await tx.workFile.updateMany({ where: { driveFileId }, data: { sliced: value } });
        }
      }
      await tx.workFile.updateMany({
        where: { id: { in: plan.missingIds } },
        data: { present: false },
      });
      // 隠している作品にファイルが来たら、気付けるように未整理へ戻す
      await tx.work.updateMany({
        where: { id: { in: plan.arrivedWorkIds }, keep: { in: HIDDEN_KEEPS } },
        data: { keep: null },
      });
      // 読み込みの後に画面で直された項目は上書きしない
      for (const { id, name, category } of plan.workUpdates) {
        if (name !== undefined) {
          await tx.work.updateMany({ where: { id, nameEdited: false }, data: { name } });
        }
        if (category !== undefined) {
          await tx.work.updateMany({ where: { id, categoryEdited: false }, data: { category } });
        }
      }
    },
    { timeout: 60_000 },
  );

  return {
    ok: true,
    at: new Date().toISOString(),
    added: plan.creates.length,
    changed: plan.updates.length,
    missing: plan.missingIds.length,
  };
}

// 定期実行と画面の操作はモジュールの実体が別になりうるので、実行中の印は globalThis に置く
const globalForImport = globalThis as unknown as { driveImport?: Promise<ImportResult> };

/** 失敗の結果で上書きしても、最後に成功した日時が残るようにする。 */
async function lastSuccessAt(prisma: PrismaClient): Promise<string | undefined> {
  try {
    const setting = await prisma.appSetting.findUnique({ where: { key: LAST_IMPORT_KEY } });
    if (!setting) return undefined;
    const last: ImportResult = JSON.parse(setting.value);
    return last.ok ? last.at : last.lastOkAt;
  } catch {
    return undefined;
  }
}

/** 実行中に呼ばれた場合は、その回の結果を返す（二重に走らせない）。 */
export function runImport(prisma: PrismaClient, source?: DriveSource): Promise<ImportResult> {
  globalForImport.driveImport ??= (async () => {
    let result: ImportResult;
    try {
      const config = source ? null : readDriveConfig();
      const target = source ?? (config && createDriveSource(config));
      if (!target) throw new DriveError("Googleドライブの接続が設定されていません");
      result = await importOnce(prisma, target);
    } catch (error) {
      // DBや通信の例外の文言にはIDなどが混ざりうるので、こちらで作った文言だけを出す
      const message =
        error instanceof DriveError ? error.message : "取り込みに失敗しました";
      console.error(`[drive-import] ${message} (${error instanceof Error ? error.name : "unknown"})`);
      const lastOkAt = await lastSuccessAt(prisma);
      result = { ok: false, at: new Date().toISOString(), error: message, lastOkAt };
    }
    const value = JSON.stringify(result);
    await prisma.appSetting.upsert({
      where: { key: LAST_IMPORT_KEY },
      create: { key: LAST_IMPORT_KEY, value },
      update: { value },
    });
    return result;
  })().finally(() => {
    globalForImport.driveImport = undefined;
  });
  return globalForImport.driveImport;
}
