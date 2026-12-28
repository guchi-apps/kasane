/**
 * フィラメント在庫の読み書き。
 *
 * **保存する操作はすべて `update()` を通す。** 読み込み・加工・書き戻しを別々に呼ぶと、
 * 別のリクエストの変更を古い内容で上書きして消す。`update()` は `app_settings` の1行
 * （使用中のスプール）を `FOR UPDATE` で確保してから読むので、更新どうしは1本ずつになる。
 *
 * DBテスト（`store.db.test.ts`）から直接読めるように、`@/` の別名と `lib/db.ts` は使わない。
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import type { FilamentDocument, Material, Spool, Usage, UsageSource, Weighing } from "./calc.ts";

/** 使用中のスプールのID（無ければ空文字）。更新の排他に使う行を兼ねる */
const ACTIVE_KEY = "filament_active_spool";

async function load(db: Prisma.TransactionClient): Promise<FilamentDocument> {
  const rows = await db.filamentSpool.findMany({
    orderBy: { seq: "asc" },
    include: { weighings: { orderBy: { seq: "asc" } }, usages: { orderBy: { seq: "asc" } } },
  });
  const active = await db.appSetting.findUnique({ where: { key: ACTIVE_KEY } });
  const spools: Spool[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    material: row.material as Material,
    color: row.color,
    purchasedOn: row.purchasedOn,
    netG: row.netG,
    tareG: row.tareG,
    archived: row.archived,
    memo: row.memo,
    // 挿入順で読んでから安定ソートする。日付と登録時刻が同じ記録は、後に入れたほうが後ろになる
    weighings: row.weighings
      .map(({ id, date, grossG, recordedAt }) => ({ id, date, grossG, recordedAt }))
      .sort(compare),
    usages: row.usages
      .map(({ id, date, grams, note, recordedAt, source, jobKey }) => ({
        id,
        date,
        grams,
        note,
        recordedAt,
        source: source as UsageSource,
        jobKey,
      }))
      .sort(compare),
  }));
  const activeId = spools.find((spool) => spool.id === active?.value && !spool.archived)?.id ?? null;
  return { activeId, spools };
}

function compare(a: Weighing | Usage, b: Weighing | Usage): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.recordedAt !== b.recordedAt) return a.recordedAt < b.recordedAt ? -1 : 1;
  return 0;
}

/**
 * 記録の差分。消す分と足す分だけを返し、残る記録の行は作り直さない（後で印刷の記録とひも付けるため）。
 * 残る記録の内容か順序が変わるとき（取り込みでの置き換え）は、全部入れ直す。
 */
function diffRecords<T extends Weighing | Usage>(before: T[], after: T[]): { remove: string[] | "all"; add: T[] } {
  const beforeIds = new Set(before.map((item) => item.id));
  const afterIds = new Set(after.map((item) => item.id));
  const survivors = before.filter((item) => afterIds.has(item.id));
  const kept = after.filter((item) => beforeIds.has(item.id));
  const add = after.filter((item) => !beforeIds.has(item.id));
  // 足す行は挿入順が後ろになる。日時が同じ既存の記録より前へ入れる必要があるときも入れ直す
  const reordered = add.some((item) =>
    after.slice(after.indexOf(item) + 1).some((next) => beforeIds.has(next.id) && compare(item, next) === 0),
  );
  if (reordered || JSON.stringify(survivors) !== JSON.stringify(kept)) return { remove: "all", add: after };
  return { remove: before.filter((item) => !afterIds.has(item.id)).map((item) => item.id), add };
}

async function save(tx: Prisma.TransactionClient, before: FilamentDocument, after: FilamentDocument) {
  const previous = new Map(before.spools.map((spool) => [spool.id, spool]));
  const remaining = new Set(after.spools.map((spool) => spool.id));

  const removed = before.spools.filter((spool) => !remaining.has(spool.id)).map((spool) => spool.id);
  if (removed.length > 0) await tx.filamentSpool.deleteMany({ where: { id: { in: removed } } });

  // 消す方を全スプールで先に済ませる。`jobKey` は一意なので、記録が別のスプールへ移る取り込みで衝突しないように
  const additions: (() => Promise<unknown>)[] = [];
  for (const spool of after.spools) {
    const old = previous.get(spool.id);
    const { weighings, usages, ...fields } = spool;
    if (!old) await tx.filamentSpool.create({ data: fields });
    else if (JSON.stringify({ ...old, weighings, usages }) !== JSON.stringify(spool)) {
      await tx.filamentSpool.update({ where: { id: spool.id }, data: fields });
    }

    const weighingDiff = diffRecords(old?.weighings ?? [], weighings);
    if (weighingDiff.remove === "all" || weighingDiff.remove.length > 0) {
      const ids = weighingDiff.remove === "all" ? undefined : { in: weighingDiff.remove };
      await tx.filamentWeighing.deleteMany({ where: { spoolId: spool.id, id: ids } });
    }
    const usageDiff = diffRecords(old?.usages ?? [], usages);
    if (usageDiff.remove === "all" || usageDiff.remove.length > 0) {
      const ids = usageDiff.remove === "all" ? undefined : { in: usageDiff.remove };
      await tx.filamentUsage.deleteMany({ where: { spoolId: spool.id, id: ids } });
    }

    // 1件ずつ入れて、並び順（seq）が配列の順になるようにする
    for (const item of weighingDiff.add) {
      additions.push(() => tx.filamentWeighing.create({ data: { ...item, spoolId: spool.id } }));
    }
    for (const item of usageDiff.add) {
      additions.push(() => tx.filamentUsage.create({ data: { ...item, spoolId: spool.id } }));
    }
  }
  for (const add of additions) await add();

  if (before.activeId !== after.activeId) {
    await tx.appSetting.update({ where: { key: ACTIVE_KEY }, data: { value: after.activeId ?? "" } });
  }
}

/** デッドロックや書き込みの競合で失敗したトランザクションは、何も書いていないのでやり直せる。 */
async function retryOnConflict<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      const conflict = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";
      if (!conflict || attempt >= 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 20));
    }
  }
}

export function createFilamentStore(prisma: PrismaClient) {
  return {
    /** いまの内容を読む（ロックはしない）。3テーブルが同じ時点になるようにトランザクションで読む。 */
    read(): Promise<FilamentDocument> {
      return prisma.$transaction((tx) => load(tx));
    },

    /**
     * 読み込み・加工・書き戻しを1つの排他区間で行い、`mutate` の戻り値を返す。
     * 在庫と一緒に書くもの（プリンター連携の記録）は `tx` を使う。
     */
    async update<T>(
      mutate: (document: FilamentDocument, tx: Prisma.TransactionClient) => T | Promise<T>,
    ): Promise<T> {
      return retryOnConflict(async () => {
        // ロックする行を用意する。同時に作っても片方は読み飛ばされる（デッドロックになった側はやり直す）
        await prisma.appSetting.createMany({ data: [{ key: ACTIVE_KEY, value: "" }], skipDuplicates: true });
        return prisma.$transaction(
          async (tx) => {
            // **最初の文にする。** 先に普通の SELECT をすると、ロック待ちの前の内容を読み続ける
            await tx.$queryRaw`SELECT \`key\` FROM app_settings WHERE \`key\` = ${ACTIVE_KEY} FOR UPDATE`;
            const document = await load(tx);
            const before = structuredClone(document);
            const result = await mutate(document, tx);
            await save(tx, before, document);
            return result;
          },
          { maxWait: 10_000, timeout: 30_000 },
        );
      });
    },
  };
}
