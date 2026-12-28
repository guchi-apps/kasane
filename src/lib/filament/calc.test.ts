// kurashio の `tests/test_filament.py` の計算と正規化の場面。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { computeRemaining, MAX_MEMO_LENGTH, normalizeDocument, round1 } from "./calc.ts";

function spool(overrides: Record<string, unknown> = {}) {
  const base = { id: "s1", name: "サンプル PLA", material: "PLA", color: "#8C8F94", net_g: 1000, tare_g: 152 };
  return normalizeDocument({ spools: [{ ...base, ...overrides }] }).spools[0];
}

const weighing = (date: string, gross: number, recordedAt = "2026-09-14T10:00:00+09:00") => ({
  id: `w-${date}`,
  date,
  gross_g: gross,
  recorded_at: recordedAt,
});

const usage = (date: string, grams: number, recordedAt = "2026-09-18T20:00:00+09:00") => ({
  id: `u-${date}-${grams}`,
  date,
  grams,
  recorded_at: recordedAt,
});

const remaining = (overrides: Record<string, unknown>) => computeRemaining(spool(overrides));

test("計量した全体重量から空スプールを引く", () => {
  const result = remaining({ weighings: [weighing("2026-08-10", 1011)] });
  assert.deepEqual([result.remainingG, result.percent, result.base.kind, result.level], [859, 86, "weighing", "ok"]);
});

test("計量がなければ初期量から引く", () => {
  const result = remaining({ usages: [usage("2026-09-18", 26)] });
  assert.deepEqual([result.remainingG, result.base.kind, result.usedSinceG], [974, "initial", 26]);
});

test("計量より後の使用量を引く", () => {
  const result = remaining({
    weighings: [weighing("2026-09-14", 611)],
    usages: [usage("2026-09-18", 26), usage("2026-09-21", 42)],
  });
  assert.deepEqual([result.remainingG, result.percent, result.usedSinceCount], [391, 39, 2]);
});

test("計量より前の使用量は、量った重さに含まれているので引かない", () => {
  const result = remaining({
    weighings: [weighing("2026-09-14", 611)],
    usages: [usage("2026-09-10", 80), usage("2026-09-18", 26)],
  });
  assert.deepEqual([result.remainingG, result.usedSinceCount], [433, 1]);
});

test("計量のあとに前の日の使用量を入れても数えない", () => {
  const result = remaining({
    weighings: [weighing("2026-09-14", 611)],
    usages: [usage("2026-09-13", 50, "2026-09-15T09:00:00+09:00")],
  });
  assert.equal(result.remainingG, 459);
});

test("同じ日は登録した時刻で前後を決める", () => {
  const result = remaining({
    weighings: [weighing("2026-09-14", 611)],
    usages: [usage("2026-09-14", 30, "2026-09-14T09:00:00+09:00"), usage("2026-09-14", 20, "2026-09-14T11:00:00+09:00")],
  });
  assert.equal(result.remainingG, 439);
});

test("後から入れても、日付が新しい計量が基準になる", () => {
  const result = remaining({ weighings: [weighing("2026-09-14", 611), weighing("2026-09-01", 900)] });
  assert.equal(result.remainingG, 459);
});

test("日付と登録時刻が同じ計量は、後に並ぶほうが基準になる", () => {
  const result = remaining({
    weighings: [
      { ...weighing("2026-09-14", 900), id: "a" },
      { ...weighing("2026-09-14", 611), id: "b" },
    ],
  });
  assert.equal(result.remainingG, 459);
});

test("空スプールの重さが分からなければ計量を基準にしない", () => {
  const result = remaining({ tare_g: null, weighings: [weighing("2026-09-14", 611)] });
  assert.deepEqual([result.base.kind, result.remainingG], ["initial", 1000]);
});

test("残量は0を下回らず、割合は100%で止まる", () => {
  const empty = remaining({ usages: [usage("2026-09-18", 1200)] });
  assert.deepEqual([empty.remainingG, empty.level], [0, "empty"]);
  const overweight = remaining({ weighings: [weighing("2026-09-14", 1200)] });
  assert.deepEqual([overweight.remainingG, overweight.percent], [1048, 100]);
});

test("10%未満で残りわずかになる", () => {
  const ok = remaining({ weighings: [weighing("2026-09-14", 152 + 99)] });
  assert.deepEqual([ok.percent, ok.level], [10, "ok"]);
  const low = remaining({ weighings: [weighing("2026-09-14", 152 + 90)] });
  assert.deepEqual([low.percent, low.level], [9, "low"]);
});

test("丸め方は Python の round と同じ", () => {
  assert.deepEqual([26.25, 26.75, 0.15, 2.675].map(round1), [26.2, 26.8, 0.1, 2.7]);
});

// 期待値は kurashio の `compute_remaining()` に架空のデータを通して作ったもの
test("kurashio が計算した残量と一致する", () => {
  const cases = JSON.parse(readFileSync(new URL("./kurashio-remaining.json", import.meta.url), "utf8"));
  assert.ok(cases.length > 50);
  for (const item of cases) {
    const result = computeRemaining(normalizeDocument({ spools: [item.spool] }).spools[0]);
    assert.deepEqual(
      {
        remaining_g: result.remainingG,
        percent: result.percent,
        level: result.level,
        used_since_g: result.usedSinceG,
        used_since_count: result.usedSinceCount,
      },
      item.expected,
      item.spool.id,
    );
  }
});

test("壊れた記録を捨てて、既定値を補う", () => {
  const document = normalizeDocument({
    active_id: "missing",
    spools: [
      { name: "" },
      "壊れた行",
      {
        name: "  Ｓａｍｐｌｅ  PLA ",
        material: "ナイロン",
        color: "red",
        net_g: "abc",
        tare_g: -5,
        usages: [{ date: "2026-13-40", grams: 10 }, { date: "2026-09-18", grams: 0 }],
      },
    ],
  });
  assert.equal(document.activeId, null);
  assert.equal(document.spools.length, 1);
  const [item] = document.spools;
  assert.deepEqual(
    [item.name, item.material, item.color, item.netG, item.tareG, item.usages],
    ["Sample PLA", "その他", null, 1000, null, []],
  );
});

test("使い切りのスプールは使用中から外す", () => {
  const document = normalizeDocument({ active_id: "s1", spools: [{ id: "s1", name: "A", archived: true }] });
  assert.equal(document.activeId, null);
});

test("形の違う入力は空の在庫にする", () => {
  assert.deepEqual(normalizeDocument(null), { activeId: null, spools: [] });
  assert.deepEqual(normalizeDocument("x"), { activeId: null, spools: [] });
});

test("出どころの無い古い使用量は手入力として読む", () => {
  const [entry] = spool({ usages: [usage("2026-09-18", 10)] }).usages;
  assert.deepEqual([entry.source, entry.jobKey], ["manual", null]);
});

test("メモは長さで切り、無いものは空にする", () => {
  const document = normalizeDocument({
    spools: [{ name: "A", memo: "あ".repeat(600) }, { name: "メモの無い記録" }],
  });
  assert.equal(document.spools[0].memo.length, MAX_MEMO_LENGTH);
  assert.equal(document.spools[1].memo, "");
});
