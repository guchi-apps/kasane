import assert from "node:assert/strict";
import { test } from "node:test";
import { commandPhase, isExecuting, printerBlocker, printerFileName, stoppableJob, type CommandRow } from "./command.ts";
import { applyPost, buildView } from "./state.ts";

const now = new Date("2026-09-21T12:00:00+09:00");
const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);
const command = (status: string, extra: Partial<CommandRow> = {}): CommandRow => ({
  kind: "start",
  status,
  expiresAt: at(120),
  sentAt: null,
  ...extra,
});

test("期限を過ぎた指示は、許可を出す前なら期限切れ、出した後で報告が無ければ要確認", () => {
  assert.equal(commandPhase(command("pending"), at(119)), "waiting");
  assert.equal(commandPhase(command("pending"), at(120)), "expired");
  assert.equal(commandPhase(command("claimed"), at(120)), "expired");
  assert.equal(commandPhase(command("sending"), at(121)), "starting");
  assert.equal(commandPhase(command("sending"), at(240)), "needs_check");
});

test("受け取ったまま報告が無い停止は、止まったか分からないので要確認", () => {
  const stop = (status: string) => command(status, { kind: "stop" });
  assert.equal(commandPhase(stop("claimed"), at(119)), "transferring");
  assert.equal(commandPhase(stop("claimed"), at(120)), "needs_check");
  assert.equal(commandPhase(stop("pending"), at(120)), "expired");
});

test("送ったあと状態が変わらなければ要確認", () => {
  const sent = command("sent", { sentAt: at(30) });
  assert.equal(commandPhase(sent, at(149)), "starting");
  assert.equal(commandPhase(sent, at(150)), "needs_check");
  assert.equal(commandPhase(command("unknown"), now), "needs_check");
});

const view = (state: string, { age = 0, error = 0, acknowledged = false, connected = true } = {}) => {
  const { record } = applyPost(null, { connected, report: { gcode_state: state, print_error: error } }, now);
  return buildView({ ...record, acknowledged }, at(age));
};

test("開始できるのは、最新の状態が待機中か完了でエラーが無いとき", () => {
  assert.equal(printerBlocker(view("IDLE", { age: 180 })), null);
  assert.equal(printerBlocker(view("FINISH")), null);
  assert.ok(printerBlocker(view("IDLE", { age: 181 })), "受信が途切れた");
  assert.ok(printerBlocker(view("IDLE", { connected: false })), "通信断");
  assert.ok(printerBlocker(view("IDLE", { error: 1 })));
  for (const busy of ["PREPARE", "RUNNING", "PAUSE", "SOMETHING"]) assert.ok(printerBlocker(view(busy)), busy);
  assert.ok(printerBlocker(view("FAILED")));
  assert.equal(printerBlocker(view("FAILED", { acknowledged: true })), null);
});

test("停止は、受信が古くても直近が印刷中なら出せる", () => {
  assert.ok(stoppableJob(view("RUNNING", { age: 600 })));
  assert.ok(stoppableJob(view("PAUSE")));
  assert.equal(stoppableJob(view("IDLE")), null);
});

test("転送名は .gcode.3mf だけ。扱えない文字は置き換える", () => {
  assert.deepEqual(printerFileName("分類/箱_v2.gcode.3mf"), { fileName: "箱_v2.gcode.3mf", jobName: "箱_v2" });
  assert.equal(printerFileName("..a?#b.gcode.3mf")?.jobName, "a__b");
  // 正規化で半角に変わる記号も置き換える
  assert.equal(printerFileName("箱／蓋：Ａ＃１％＊？＂＜＞｜＼.gcode.3mf")?.jobName, "箱_蓋_A_1________");
  assert.equal(printerFileName("… 箱.gcode.3mf")?.jobName, "箱");
  assert.equal(printerFileName("箱.3mf"), null);
});

test("指示を実行中とみなすのは、受け取りから送信の報告まで。期限で打ち切る", () => {
  assert.equal(isExecuting(command("claimed"), at(119)), true);
  assert.equal(isExecuting(command("claimed"), at(120)), false);
  assert.equal(isExecuting(command("sending"), at(239)), true);
  assert.equal(isExecuting(command("sending"), at(240)), false);
  // 送り終えた後は、次の指示を取りに来る
  assert.equal(isExecuting(command("sent", { sentAt: at(10) }), at(11)), false);
  assert.equal(isExecuting(command("pending"), at(1)), false);
});
