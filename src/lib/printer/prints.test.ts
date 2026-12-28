import assert from "node:assert/strict";
import { test } from "node:test";
import { planPrint } from "./prints.ts";
import { buildSnapshot } from "./state.ts";

const snap = (gcodeState: string, percent = 40, name = "benchy") =>
  buildSnapshot({ gcode_state: gcodeState, mc_percent: percent, subtask_name: name }, new Date());

const open = { jobName: "benchy", progress: 40 };

test("動き始めたら記録を作り、続いているあいだは増やさない", () => {
  assert.deepEqual(planPrint(null, null, snap("RUNNING", 1)).create, { jobName: "benchy", progress: 1 });
  // 収集の再起動などで直前の状態が無くても、同じ名前で進捗が戻っていなければ同じ印刷
  const same = planPrint(open, null, snap("RUNNING", 55));
  assert.equal(same.create, null);
  assert.equal(same.open?.status, "printing");
  // 準備中の進捗は前の印刷の値が残っていることがあるので使わない
  assert.equal(planPrint(null, null, snap("PREPARE", 100)).create?.progress, null);
});

test("進捗が戻る・名前が変わるのは別の印刷", () => {
  for (const current of [snap("RUNNING", 2), snap("RUNNING", 50, "hook")]) {
    const plan = planPrint(open, null, current);
    assert.equal(plan.open?.status, "unknown");
    assert.ok(plan.create);
  }
});

test("完了・停止は、直前まで動いていたときだけ記録する", () => {
  assert.deepEqual(planPrint(open, snap("RUNNING"), snap("FINISH", 100)).open, {
    status: "finished",
    progress: 100,
    ended: true,
  });
  assert.equal(planPrint(open, snap("RUNNING"), snap("FAILED", 42)).open?.status, "stopped");
  // 収集が止まっていた間に終わった
  assert.deepEqual(planPrint(open, null, snap("FINISH", 100)).open, { status: "unknown", ended: false });
  assert.equal(planPrint(open, null, snap("IDLE")).open?.status, "unknown");
  assert.equal(planPrint(null, snap("RUNNING"), snap("FINISH")).create, null);
});
