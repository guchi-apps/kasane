// DBを通すテスト。CIにはDBが無いので、接続先を渡したときだけ動く（手順は README の「開発」）。
import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { computeRemaining } from "./calc.ts";
import { applyImport, parseImport } from "./import.ts";
import * as ops from "./ops.ts";
import { createFilamentStore } from "./store.ts";

const url = process.env.FILAMENT_TEST_DATABASE_URL;

describe("DBへの保存", { skip: !url }, () => {
  // 中身を全部消すので、ローカルの `_test` で終わるDBにしか接続しない
  if (!url) return;
  const target = new URL(url);
  assert.ok(["localhost", "127.0.0.1"].includes(target.hostname) && target.pathname.endsWith("_test"));

  const prisma = new PrismaClient({ datasourceUrl: url });
  const store = createFilamentStore(prisma);

  beforeEach(async () => {
    await prisma.filamentSpool.deleteMany();
    await prisma.appSetting.deleteMany();
  });
  after(() => prisma.$disconnect());

  const add = (name: string, fields: Record<string, unknown> = {}) =>
    store.update((document) => ops.addSpool(document, { name, ...fields }).id);

  test("保存した内容を読み直せる", async () => {
    const id = await add("A", { tareG: 152, currentGrossG: 611, memo: "1行目\n2行目" });
    await store.update((d) => ops.recordUsage(d, id, 30, undefined, "テスト", new Date(Date.now() + 1000)));
    await store.update((d) => ops.updateSpool(d, id, { name: "改名" }));
    const document = await store.read();
    assert.equal(document.activeId, id);
    assert.deepEqual([document.spools[0].name, document.spools[0].memo], ["改名", "1行目\n2行目"]);
    assert.equal(computeRemaining(document.spools[0]).remainingG, 429);

    await store.update((d) => ops.removeUsage(d, id, d.spools[0].usages[0].id));
    await store.update((d) => ops.removeWeighing(d, id, d.spools[0].weighings[0].id));
    assert.equal(computeRemaining((await store.read()).spools[0]).remainingG, 1000);

    await store.update((d) => ops.deleteSpool(d, id));
    assert.deepEqual(await store.read(), { activeId: null, spools: [] });
  });

  test("過去の日付の記録を足しても、既存の行は作り直さない", async () => {
    const id = await add("A");
    await store.update((d) => ops.recordUsage(d, id, 1, undefined, ""));
    const [before] = await prisma.filamentUsage.findMany();
    await store.update((d) => ops.recordUsage(d, id, 2, "2026-01-01", ""));
    assert.equal((await prisma.filamentUsage.findUnique({ where: { spoolId_id: { spoolId: id, id: before.id } } }))?.seq, before.seq);
  });

  test("同時に更新しても記録が消えない", async () => {
    const ids = [];
    for (const name of ["A", "B", "C", "D"]) ids.push(await add(name));
    await Promise.all(
      ids.flatMap((id) => Array.from({ length: 5 }, () => store.update((d) => ops.recordUsage(d, id, 1, undefined, "")))),
    );
    assert.deepEqual((await store.read()).spools.map((spool) => spool.usages.length), [5, 5, 5, 5]);
  });

  test("最初の書き込みが同時でも、行は1つで全部残る", async () => {
    await Promise.all(["A", "B", "C", "D"].map((name) => add(name)));
    const document = await store.read();
    assert.deepEqual(document.spools.map((spool) => spool.name).sort(), ["A", "B", "C", "D"]);
    assert.notEqual(document.activeId, null);
  });

  test("同じ造形を同時に記録しても1回だけ", async () => {
    await add("A");
    const outcomes = await Promise.all(
      Array.from({ length: 4 }, () => store.update((d) => ops.recordAutoUsage(d, { grams: 5, jobKey: "sample@1" }))),
    );
    assert.equal(outcomes.filter((outcome) => outcome === "recorded").length, 1);
  });

  test("失敗した操作は何も書かず、次の更新を止めない", async () => {
    await add("A");
    await assert.rejects(
      store.update((d) => {
        d.spools[0].name = "書かれない";
        ops.recordUsage(d, "nope", 10, undefined, "");
      }),
      ops.SpoolNotFound,
    );
    await store.update((d) => ops.setActive(d, null));
    assert.equal((await store.read()).spools[0].name, "A");
  });

  test("取り込みは2回実行しても重複せず、配列の順を保つ", async () => {
    const weighing = (id: string, gross: number) => ({
      id,
      date: "2026-09-14",
      gross_g: gross,
      recorded_at: "2026-09-14T10:00:00+09:00",
    });
    // IDの並びと配列の順を逆にして、後ろの要素が基準になることを確かめる
    const data = JSON.stringify({
      active_id: "s1",
      spools: [{ id: "s1", name: "A", tare_g: 152, weighings: [weighing("z", 900), weighing("a", 611)] }],
    });
    const run = () => store.update((d) => applyImport(d, parseImport(data).document));
    await run();
    const once = await store.read();
    await run();
    assert.deepEqual(await store.read(), once);
    assert.equal(computeRemaining(once.spools[0]).remainingG, 459);
  });
});
