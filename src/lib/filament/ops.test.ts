// kurashio の `tests/test_filament.py` の操作の場面。件数と大きさの上限は持ち込まないので移していない。
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildViews, computeRemaining, type FilamentDocument } from "./calc.ts";
import * as ops from "./ops.ts";

const NOW = new Date("2026-09-21T13:30:00+09:00");
const later = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);

const empty = (): FilamentDocument => ({ activeId: null, spools: [] });

function add(document: FilamentDocument, fields: Record<string, unknown> = {}) {
  return ops.addSpool(document, { name: "サンプル PLA", tareG: 152, ...fields }, NOW);
}

function setup(fields: Record<string, unknown> = {}) {
  const document = empty();
  const spool = add(document, fields);
  return { document, spool };
}

const remainingG = (document: FilamentDocument, index = 0) => computeRemaining(document.spools[index]).remainingG;

test("最初の1本は使用中になり、2本目はならない", () => {
  const { document, spool } = setup();
  add(document, { name: "B" });
  assert.equal(document.activeId, spool.id);
  assert.equal(document.spools.length, 2);
});

test("いまの全体重量は最初の計量になる", () => {
  const { document } = setup({ currentGrossG: 611 });
  const [view] = buildViews(document);
  assert.deepEqual([view.remainingG, view.base.kind, view.weighings[0].date], [459, "weighing", "2026-09-21"]);
});

test("追加の入力の誤りを断る", () => {
  const document = empty();
  for (const fields of [{ name: " " }, { netG: 0 }, { tareG: 99999 }, { purchasedOn: "2099-01-01" }]) {
    assert.throws(() => add(document, fields), ops.FilamentError);
  }
  assert.throws(() => add(document, { tareG: null, currentGrossG: 611 }), ops.FilamentError);
  assert.equal(document.spools.length, 0);
});

test("使用量を記録して取り消せる", () => {
  const { document, spool } = setup();
  ops.recordUsage(document, spool.id, 42, "2026-09-20", "テスト造形", NOW);
  const [view] = buildViews(document);
  assert.deepEqual([view.remainingG, view.usages[0].note, view.usages[0].counted], [958, "テスト造形", true]);
  ops.removeUsage(document, spool.id, view.usages[0].id);
  assert.equal(remainingG(document), 1000);
  assert.throws(() => ops.removeUsage(document, spool.id, "nope"), ops.SpoolNotFound);
});

test("使用量の入力の誤りを断る", () => {
  const { document, spool } = setup();
  const record = (grams: unknown, date?: string) => () => ops.recordUsage(document, spool.id, grams, date, "", NOW);
  for (const call of [record(0), record("abc"), record(10, "2099-01-01"), record(10, "2026/09/01")]) {
    assert.throws(call, ops.FilamentError);
  }
  assert.throws(() => ops.recordUsage(document, "nope", 10, undefined, "", NOW), ops.SpoolNotFound);
});

test("計量すると基準が置き換わる", () => {
  const { document, spool } = setup();
  ops.recordUsage(document, spool.id, 100, "2026-09-10", "", NOW);
  ops.recordWeighing(document, spool.id, 700, "2026-09-20", later(1));
  const [view] = buildViews(document);
  assert.deepEqual([view.remainingG, view.usages[0].counted], [548, false]);
});

test("空スプールの重さが無ければ計量を受けない", () => {
  const { document, spool } = setup({ tareG: null });
  assert.throws(() => ops.recordWeighing(document, spool.id, 700, undefined, NOW), ops.FilamentError);
  assert.equal(spool.weighings.length, 0);
});

test("計量を取り消せる", () => {
  const { document, spool } = setup({ currentGrossG: 611 });
  ops.removeWeighing(document, spool.id, spool.weighings[0].id);
  assert.equal(remainingG(document), 1000);
});

test("使い切りは使用中から外れ、選び直せない", () => {
  const { document, spool } = setup();
  ops.updateSpool(document, spool.id, { archived: true }, NOW);
  assert.equal(document.activeId, null);
  assert.throws(() => ops.setActive(document, spool.id), ops.FilamentError);
});

test("使用中を切り替えて外せる", () => {
  const { document } = setup();
  const other = add(document, { name: "B" });
  ops.setActive(document, other.id);
  assert.equal(document.activeId, other.id);
  ops.setActive(document, null);
  assert.equal(document.activeId, null);
  assert.throws(() => ops.setActive(document, "nope"), ops.SpoolNotFound);
});

test("更新は送った項目だけを直す", () => {
  const { document, spool } = setup({ color: "#ffffff" });
  ops.updateSpool(document, spool.id, { name: "改名" }, NOW);
  assert.deepEqual([spool.name, spool.color, spool.tareG], ["改名", "#FFFFFF", 152]);
  ops.updateSpool(document, spool.id, { tareG: null }, NOW);
  assert.equal(spool.tareG, null);
});

test("メモは改行を残して保存し、null で消せる", () => {
  const { document, spool } = setup({ memo: "  ノズル200℃\r\n乾燥50℃ 4時間  " });
  ops.updateSpool(document, spool.id, { name: "改名" }, NOW);
  assert.equal(spool.memo, "ノズル200℃\n乾燥50℃ 4時間");
  ops.updateSpool(document, spool.id, { memo: null }, NOW);
  assert.equal(spool.memo, "");
});

test("削除すると使用中も外れる", () => {
  const { document, spool } = setup();
  ops.deleteSpool(document, spool.id);
  assert.deepEqual(document, empty());
});

test("使い切りは一覧の末尾へ寄る", () => {
  const { document, spool } = setup({ name: "A" });
  add(document, { name: "B" });
  ops.updateSpool(document, spool.id, { archived: true }, NOW);
  assert.deepEqual(buildViews(document).map((view) => view.name), ["B", "A"]);
});

const auto = (document: FilamentDocument, overrides: Record<string, unknown> = {}) =>
  ops.recordAutoUsage(document, { grams: 24.4, jobKey: "sample@1", jobName: "テスト造形", ...overrides }, NOW);

test("自動記録は使用中のスプールへ入り、出どころが残る", () => {
  const { document, spool } = setup();
  const other = add(document, { name: "B" });
  assert.equal(auto(document), "recorded");
  assert.equal(other.usages.length, 0);
  const [entry] = spool.usages;
  assert.deepEqual(
    [entry.grams, entry.source, entry.jobKey, entry.note, entry.date],
    [24.4, "auto", "sample@1", "テスト造形", "2026-09-21"],
  );
});

test("途中停止の概算には印が付く", () => {
  const { document, spool } = setup();
  auto(document, { estimated: true });
  assert.equal(spool.usages[0].source, "auto_estimate");
});

test("同じ造形は、使用中を切り替えても二重に引かない", () => {
  const { document, spool } = setup();
  const other = add(document, { name: "B" });
  auto(document);
  ops.setActive(document, other.id);
  assert.equal(auto(document), "duplicate");
  assert.deepEqual([spool.usages.length, other.usages.length], [1, 0]);
});

test("使用中が無ければ自動記録しない", () => {
  const { document, spool } = setup();
  ops.setActive(document, null);
  assert.equal(auto(document), "no_active_spool");
  assert.equal(spool.usages.length, 0);
});

test("範囲外の量は自動記録しない", () => {
  const { document, spool } = setup();
  for (const grams of [0, -1, 99999, "abc", null, true]) assert.equal(auto(document, { grams }), "invalid");
  assert.equal(spool.usages.length, 0);
});

test("自動記録も残量から引く", () => {
  const { document } = setup({ currentGrossG: 762 });
  auto(document);
  assert.equal(remainingG(document), 585.6);
});
