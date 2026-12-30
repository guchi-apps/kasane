import assert from "node:assert/strict";
import { test } from "node:test";
import {
  HEARTBEAT_LOST_MS,
  isSliceable,
  LOST_MS,
  parseSliceOptions,
  parseSliceReport,
  slicePhase,
  slicerState,
  sliceResultPath,
  SLICER_QUIET_MS,
  sliceSteps,
} from "./slice.ts";
import { printSource } from "./target.ts";

const now = new Date("2026-09-21T12:00:00+09:00");
const MD5 = "a".repeat(32);

const slice = {
  status: "done",
  claimedAt: null,
  heartbeatAt: null,
  sourceMd5: MD5,
  driveFileId: "result-1",
  md5: "b".repeat(32),
  support: false,
  copies: 1,
  orient: false,
  layerHeight: 0.2,
  bedTemp: 65,
};
const file = { path: "サンプル/箱_v2.stl", type: "stl", sliced: false, driveFileId: "source-1", md5: MD5, slice };

test("スライスできるのは STL・STEP・未スライスの3MF", () => {
  assert.equal(isSliceable({ type: "stl", sliced: false }), true);
  assert.equal(isSliceable({ type: "step", sliced: null }), true);
  assert.equal(isSliceable({ type: "3mf", sliced: false }), true);
  assert.equal(isSliceable({ type: "3mf", sliced: true }), false);
  // 読めなかった3MFは、スライス済みかもしれないので対象にしない
  assert.equal(isSliceable({ type: "3mf", sliced: null }), false);
  assert.equal(isSliceable({ type: "sldprt", sliced: false }), false);
});

test("結果の名前は拡張子を置き換える", () => {
  assert.equal(sliceResultPath("サンプル/箱_v2.stl"), "箱_v2.gcode.3mf");
  assert.equal(sliceResultPath("箱.gcode.3mf"), "箱.gcode.3mf");
});

test("元のファイルが変わった結果は古い。返ってこない依頼は失敗とみなす", () => {
  assert.equal(slicePhase(slice, MD5, now), "done");
  assert.equal(slicePhase(slice, "c".repeat(32), now), "stale");
  const running = { ...slice, status: "running", claimedAt: now };
  assert.equal(slicePhase(running, MD5, now), "slicing");
  assert.equal(slicePhase(running, MD5, new Date(now.getTime() + LOST_MS + 1)), "lost");
});

test("処理中の応答が途切れたら、30分待たずに失敗とみなす", () => {
  const running = { ...slice, status: "running", claimedAt: now, heartbeatAt: now };
  assert.equal(slicePhase(running, MD5, new Date(now.getTime() + HEARTBEAT_LOST_MS)), "slicing");
  assert.equal(slicePhase(running, MD5, new Date(now.getTime() + HEARTBEAT_LOST_MS + 1)), "lost");
});

test("段階: 失敗した所に印を付け、分からなければ出さない", () => {
  assert.deepEqual(sliceSteps("waiting", null), ["done", "todo", "todo", "todo"]);
  assert.deepEqual(sliceSteps("slicing", null), ["done", "current", "todo", "todo"]);
  assert.deepEqual(sliceSteps("slicing", "slicing"), ["done", "done", "current", "todo"]);
  assert.deepEqual(sliceSteps("failed", "saving"), ["done", "done", "done", "failed"]);
  assert.deepEqual(sliceSteps("lost", "fetching"), ["done", "failed", "todo", "todo"]);
  assert.equal(sliceSteps("failed", null), null);
});

test("スライサーの状態: 応答が無くても、処理中なら止まっているとみなさない", () => {
  const quiet = now.getTime() - SLICER_QUIET_MS - 1;
  assert.equal(slicerState({ seenAt: null, driveReady: null, busy: false }, now), "stopped");
  assert.equal(slicerState({ seenAt: quiet, driveReady: true, busy: false }, now), "stopped");
  assert.equal(slicerState({ seenAt: quiet, driveReady: null, busy: true }, now), "running");
  assert.equal(slicerState({ seenAt: now.getTime(), driveReady: false, busy: false }, now), "unready");
  assert.equal(slicerState({ seenAt: now.getTime(), driveReady: true, busy: false }, now), "running");
});

test("送る中身: 最新のスライス結果があるときだけ印刷できる", () => {
  assert.equal(printSource(file, now)?.jobName, "箱_v2");
  assert.equal(printSource(file, now)?.slice?.driveFileId, "result-1");
  assert.equal(printSource({ ...file, md5: "c".repeat(32) }, now), null);
  assert.equal(printSource({ ...file, slice: { ...slice, status: "failed" } }, now), null);
  assert.equal(printSource({ ...file, slice: null }, now), null);
  const sliced = { ...file, path: "箱.gcode.3mf", type: "3mf", sliced: true, slice: null };
  assert.equal(printSource(sliced, now)?.slice, null);
});

test("指定と報告の形を確かめる", () => {
  const form = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(values)) data.set(key, value);
    return data;
  };
  assert.deepEqual(parseSliceOptions(form({ copies: "3", support: "on" })), { copies: 3, support: true, orient: false });
  assert.equal(typeof parseSliceOptions(form({ copies: "0" })), "string");
  assert.equal(typeof parseSliceOptions(form({ copies: "21" })), "string");

  const info = { bedTemp: 65, layerHeight: 0.2, usedG: 3.7, minutes: 19 };
  const report = { attempt: 1, ok: true, driveFileId: "abc_-1", md5: MD5, info };
  assert.equal(parseSliceReport(report)?.ok, true);
  assert.equal(parseSliceReport({ ...report, driveFileId: "../x" }), null);
  assert.equal(parseSliceReport({ ...report, md5: "x" }), null);
  assert.equal(parseSliceReport({ ...report, info: undefined }), null);
  assert.deepEqual(parseSliceReport({ attempt: 2, ok: false, message: "だめ" }), { attempt: 2, ok: false, message: "だめ" });
  // 失敗の報告に付いた置き場所は、形が正しいときだけ受け取る
  const failed = { attempt: 2, ok: false, message: "だめ" };
  assert.deepEqual(parseSliceReport({ ...failed, driveFileId: "result-1" }), { ...failed, driveFileId: "result-1" });
  assert.deepEqual(parseSliceReport({ ...failed, driveFileId: "../x" }), failed);
});
