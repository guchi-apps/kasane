import assert from "node:assert/strict";
import { test } from "node:test";
import { computeRemaining, type FilamentDocument } from "./calc.ts";
import { applyImport, compareRemaining, parseImport } from "./import.ts";
import { addSpool, FilamentError } from "./ops.ts";

const exported = JSON.stringify({
  active_id: "s1",
  spools: [
    {
      id: "s1",
      name: "サンプル A",
      tare_g: 152,
      weighings: [{ id: "w1", date: "2026-09-14", gross_g: 611, recorded_at: "2026-09-14T10:00:00+09:00" }],
      usages: [{ id: "u1", date: "2026-09-18", grams: 26, recorded_at: "2026-09-18T20:00:00+09:00" }],
    },
    { id: "s2", name: "サンプル B" },
  ],
});

const empty = (): FilamentDocument => ({ activeId: null, spools: [] });

test("2回取り込んでも増えない", () => {
  const document = empty();
  applyImport(document, parseImport(exported).document);
  const once = structuredClone(document);
  applyImport(document, parseImport(exported).document);
  assert.deepEqual(document, once);
  assert.equal(document.activeId, "s1");
  assert.equal(computeRemaining(document.spools[0]).remainingG, 433);
});

test("ファイルに無いスプールは残し、あるスプールはファイルの内容にする", () => {
  const document = empty();
  applyImport(document, parseImport(exported).document);
  const own = addSpool(document, { name: "こちらで足したもの" });
  document.spools[0].usages = [];
  applyImport(document, parseImport(exported).document);
  assert.deepEqual(document.spools.map((spool) => spool.id), ["s1", "s2", own.id]);
  assert.equal(document.spools[0].usages.length, 1);
});

test("app_settings の値を包んだ形と、捨てた件数", () => {
  const wrapped = JSON.stringify({ filament_spools: JSON.stringify({ spools: [{ id: "a", name: "A", usages: [{}] }] }) });
  const parsed = parseImport(wrapped);
  assert.equal(parsed.document.spools.length, 1);
  assert.equal(parsed.skipped, 1);
});

test("形の違うデータは断る", () => {
  for (const text of ["x", "{}", "[]", JSON.stringify({ spools: [{ name: "IDなし" }] })]) {
    assert.throws(() => parseImport(text), FilamentError);
  }
});

test("kurashio が返した残量と比べる", () => {
  const { document } = parseImport(exported);
  const response = JSON.stringify({
    spools: [
      { id: "s1", name: "サンプル A", remaining_g: 433.0, percent: 43 },
      { id: "s2", name: "サンプル B", remaining_g: 999, percent: 100 },
      { id: "s3", name: "サンプル C", remaining_g: 10, percent: 1 },
    ],
  });
  assert.deepEqual(compareRemaining(document, response).map((row) => [row.id, row.match]), [
    ["s1", true],
    ["s2", false],
    ["s3", false],
  ]);
  assert.equal(compareRemaining(document, null)[0].match, null);
  assert.throws(() => compareRemaining(document, exported), FilamentError);
});
