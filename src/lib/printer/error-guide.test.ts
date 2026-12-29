import assert from "node:assert/strict";
import { test } from "node:test";
import { describeErrors, groupByGuide, guideOf } from "./error-guide.ts";

test("07FF_8007 は確かめることと対処を返し、高温の注意を添える", () => {
  const guide = guideOf("07FF_8007");
  assert.ok(guide);
  assert.match(guide.summary, /ノズルからフィラメント/);
  assert.ok(guide.steps.some((step) => step.includes("再試行")));
  assert.match(guide.caution ?? "", /高温/);
});

test("知らないコードは説明を持たない", () => {
  assert.equal(guideOf("0500_8099"), null);
  assert.equal(guideOf("HMS_0500_0300_0001_0001"), null);
  assert.equal(guideOf("toString"), null);
  assert.deepEqual(describeErrors(["0500_8099"]), ["0500_8099"]);
});

test("同じ説明になる印刷エラーとHMSは1つにまとめる", () => {
  const codes = ["07FF_8007", "0500_8099", "HMS_07FF_7000_0002_0003"];
  assert.deepEqual(
    groupByGuide(codes).map((group) => group.codes),
    [["07FF_8007", "HMS_07FF_7000_0002_0003"], ["0500_8099"]],
  );
  assert.deepEqual(describeErrors(codes), [
    "ノズルからフィラメントが出ているか確認してください（07FF_8007、HMS_07FF_7000_0002_0003）",
    "0500_8099",
  ]);
});
