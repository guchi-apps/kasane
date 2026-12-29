// kurashio の `tests/test_bambu.py` の場面（正規化・遷移・鮮度・造形の使用量）。
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyPost,
  buildReadResponse,
  buildSnapshot,
  buildView,
  detectEvents,
  detectUsage,
  STALE_SECONDS,
  type PrinterRecord,
} from "./state.ts";

const NOW = new Date("2026-09-21T12:00:00+09:00");
const after = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

/** 実機の全状態を模した `print` */
const report = (overrides: Record<string, unknown> = {}) => ({
  command: "push_status",
  gcode_state: "FINISH",
  mc_percent: 100,
  mc_remaining_time: 0,
  layer_num: 75,
  total_layer_num: 75,
  subtask_name: "benchy",
  nozzle_temper: 28.59375,
  nozzle_target_temper: 0,
  bed_temper: 28.125,
  bed_target_temper: 0,
  spd_lvl: 2,
  print_error: 0,
  hms: [],
  ams: { ams: [], tray_now: "254" },
  vt_tray: { id: "254", tray_type: "PLA", tray_color: "BCBCBCFF", remain: 0 },
  ...overrides,
});

const jobFilament = (grams = 24.41, name = "benchy", jobKey = `${name}@2026-09-21T11:20:00+09:00`) => ({
  job_key: jobKey,
  name,
  filaments: [{ id: 1, type: "PLA", color: "#BCBCBC", used_g: grams }],
});

const snap = (overrides: Record<string, unknown> = {}, filament?: unknown) =>
  buildSnapshot(report(overrides), NOW, filament);

const post = (previous: PrinterRecord | null, overrides: Record<string, unknown> | null, at = NOW, filament?: unknown) =>
  applyPost(
    previous,
    { connected: overrides !== null, report: overrides && report(overrides), jobFilament: filament },
    at,
  );

test("項目を読み替える", () => {
  const s = snap();
  assert.equal(s.state, "finished");
  assert.equal(s.rawState, "FINISH");
  assert.deepEqual([s.job.name, s.job.progressPercent, s.job.layer, s.job.totalLayers], ["benchy", 100, 75, 75]);
  assert.deepEqual(s.nozzle, { temperature: 28.6, target: 0 });
  assert.deepEqual(s.bed, { temperature: 28.1, target: 0 });
  assert.deepEqual(s.speed, { level: 2, mode: "standard" });
  assert.deepEqual(s.errors, { printError: null, hms: [] });
});

test("状態の対応。知らない値は unknown", () => {
  const cases = {
    IDLE: "idle",
    PREPARE: "preparing",
    RUNNING: "printing",
    PAUSE: "paused",
    FINISH: "finished",
    FAILED: "failed",
    CALIBRATING: "unknown",
  };
  for (const [raw, expected] of Object.entries(cases)) assert.equal(snap({ gcode_state: raw }).state, expected, raw);
});

test("残り時間と終了の目安は、動いているあいだだけ", () => {
  const printing = snap({ gcode_state: "RUNNING", mc_remaining_time: 90 });
  assert.equal(printing.job.remainingMinutes, 90);
  assert.equal(printing.job.estimatedFinishAt, "2026-09-21T13:30:00+09:00");
  const finished = snap({ mc_remaining_time: 90 });
  assert.equal(finished.job.remainingMinutes, null);
  assert.equal(finished.job.estimatedFinishAt, null);
});

test("無い項目・範囲外・数値でない値は null", () => {
  const empty = buildSnapshot({ gcode_state: "IDLE" }, NOW);
  assert.deepEqual([empty.job.progressPercent, empty.nozzle.temperature, empty.speed.mode], [null, null, null]);
  const bad = snap({ mc_percent: 250, nozzle_temper: "abc", bed_temper: true });
  assert.deepEqual([bad.job.progressPercent, bad.nozzle.temperature, bad.bed.temperature], [null, null, null]);
});

test("エラーを表記へ直す", () => {
  const { errors } = snap({
    print_error: 0x03004001,
    hms: [{ attr: 0x03000100, code: 0x00020007 }, { attr: "x", code: 1 }],
  });
  assert.deepEqual(errors.printError, { code: "0300_4001", raw: 0x03004001 });
  assert.deepEqual(errors.hms, [{ code: "HMS_0300_0100_0002_0007", severity: "serious" }]);
});

test("AMSのスロットと外付けスプール", () => {
  const tray = [
    { id: "0", tray_type: "PLA", tray_color: "FF0000FF", remain: 80, tray_sub_brands: "PLA Basic" },
    { id: "1", tray_type: "PETG", tray_color: "00ff00", remain: -1 },
    { id: "2" },
  ];
  const { ams } = snap({ ams: { ams: [{ id: "0", humidity: "4", tray }], tray_now: "1" } });
  assert.deepEqual([ams.connected, ams.activeSource, ams.activeSlot], [true, "ams", 1]);
  const [first, second, third] = ams.units[0].slots;
  assert.deepEqual(first, {
    slot: 0,
    empty: false,
    material: "PLA",
    brand: "PLA Basic",
    color: "#FF0000",
    remainPercent: 80,
  });
  assert.deepEqual([second.remainPercent, second.color], [null, "#00FF00"]);
  assert.deepEqual([third.empty, third.color], [true, null]);

  const external = snap().ams;
  assert.deepEqual([external.connected, external.units, external.activeSource], [false, [], "external"]);
  assert.deepEqual([external.externalSpool?.material, external.externalSpool?.remainPercent], ["PLA", null]);

  const none = snap({ ams: { ams: [], tray_now: "255" } }).ams;
  assert.deepEqual([none.activeSource, none.activeSlot], ["none", null]);
});

test("遷移の検出", () => {
  const running = snap({ gcode_state: "RUNNING" });
  assert.deepEqual(detectEvents(running, snap()), ["finished"]);
  assert.deepEqual(detectEvents(running, snap({ gcode_state: "FAILED" })), ["failed"]);
  assert.deepEqual(detectEvents(running, snap({ gcode_state: "PAUSE" })), ["paused"]);
  const error = snap({ gcode_state: "RUNNING", print_error: 0x03004001 });
  assert.deepEqual(detectEvents(running, error), ["error"]);
  assert.deepEqual(detectEvents(error, error), []);
  assert.deepEqual(detectEvents(snap(), snap({ hms: [{ attr: 0x03000100, code: 0x00040007 }] })), []);
  assert.deepEqual(detectEvents(null, snap()), []);
  for (const before of ["IDLE", "FINISH", "FAILED"]) {
    assert.deepEqual(detectEvents(snap({ gcode_state: before }), snap()), [], before);
  }
});

test("受信が無い・180秒を超えた・プリンター未接続では、現在値を返さない", () => {
  assert.deepEqual([buildView(null, NOW).connection, buildView(null, NOW).printer], ["no_data", null]);

  const { record } = post(null, { gcode_state: "RUNNING" });
  const online = buildView(record, after(30));
  assert.deepEqual([online.connection, online.ageSeconds, online.printer?.state], ["online", 30, "printing"]);
  assert.equal(online.lastKnown, null);
  assert.equal(buildView(record, after(STALE_SECONDS)).connection, "online");

  const stale = buildView(record, after(STALE_SECONDS + 1));
  assert.deepEqual([stale.connection, stale.printer, stale.lastKnown?.state], ["collector_stale", null, "printing"]);

  const offline = post(record, null, after(10)).record;
  const view = buildView(offline, after(10));
  assert.deepEqual([view.connection, view.printer, view.lastKnown?.state], ["printer_offline", null, "printing"]);
  assert.equal(offline.lastMessageAt, record.lastMessageAt);
});

test("2回の送信のあいだの完了を検出し、同じ状態の再送では検出しない", () => {
  const first = post(null, { gcode_state: "RUNNING" }, NOW, jobFilament());
  const second = post(first.record, {}, after(30), jobFilament());
  assert.deepEqual([second.events, second.usage?.grams], [["finished"], 24.4]);
  const third = post(second.record, {}, after(90), jobFilament());
  assert.deepEqual([third.events, third.usage], [[], null]);
});

test("最初の送信では何も検出しない", () => {
  const first = post(null, {}, NOW, jobFilament());
  assert.deepEqual([first.events, first.usage, first.before], [[], null, null]);
});

test("収集が止まっていた間に終わった印刷は、いま完了したと扱わない", () => {
  const running = post(null, { gcode_state: "RUNNING" }, NOW, jobFilament()).record;
  const resumed = post(running, {}, after(STALE_SECONDS + 1), jobFilament());
  assert.deepEqual([resumed.events, resumed.usage], [[], null]);

  // 再起動直後は、全状態より先に connected: false だけが届く
  const heartbeat = post(running, null, after(STALE_SECONDS + 1)).record;
  const full = post(heartbeat, {}, after(STALE_SECONDS + 20), jobFilament());
  assert.deepEqual([full.before, full.usage, full.record.gap], [null, null, false]);
});

test("「取り出した」の確認は、次の印刷が始まるまで保つ", () => {
  const finished: PrinterRecord = { ...post(null, {}).record, acknowledged: true };
  assert.equal(post(finished, null, after(30)).record.acknowledged, true);
  assert.equal(post(finished, {}, after(30)).record.acknowledged, true);
  assert.equal(post(finished, { gcode_state: "RUNNING" }, after(30)).record.acknowledged, false);
  assert.equal(buildView(finished, NOW).acknowledged, true);
});

test("造形の使用量の読み取り", () => {
  assert.deepEqual(snap({}, jobFilament()).job.filament, {
    jobKey: "benchy@2026-09-21T11:20:00+09:00",
    name: "benchy",
    totalGrams: 24.4,
    filaments: [{ slot: 1, material: "PLA", color: "#BCBCBC", usedGrams: 24.41 }],
  });
  assert.equal(snap().job.filament, null);
  // 前のジョブの値は使わない
  assert.equal(snap({ gcode_state: "RUNNING" }, jobFilament(24.41, "old-job")).job.filament, null);
  const unusable = [
    "not an object",
    { name: "benchy", filaments: [{ used_g: 5 }] },
    { job_key: "k", name: "benchy", filaments: [] },
    { job_key: "k".repeat(500), name: "benchy", filaments: [{ used_g: 5 }] },
    ...[0, -3, 999999, true].map((used_g) => ({ job_key: "k", name: "benchy", filaments: [{ used_g }] })),
  ];
  for (const raw of unusable) assert.equal(snap({}, raw).job.filament, null, JSON.stringify(raw));
});

test("全角文字・連続する空白を含む名前でも、使用量を読む", () => {
  const name = "ケース（大）　　ｖ２.3mf";
  const filament = snap({ subtask_name: name }, jobFilament(24.41, name)).job.filament;
  assert.equal(filament?.name, "ケース(大) v2.3mf");
  assert.equal(filament?.jobKey, "ケース(大) v2.3mf@2026-09-21T11:20:00+09:00");
});

test("引く量：完了は予定値、停止は進捗率で按分した概算", () => {
  const running = snap({ gcode_state: "RUNNING" });
  assert.deepEqual(detectUsage(running, snap({}, jobFilament())), {
    jobKey: "benchy@2026-09-21T11:20:00+09:00",
    name: "benchy",
    grams: 24.4,
    estimated: false,
  });
  for (const name of ["benchy.3mf", "benchy.gcode.3mf"]) {
    const usage = detectUsage(running, snap({ subtask_name: name }, jobFilament(24.41, name)));
    assert.equal(usage?.name, "benchy", name);
  }
  const failed = detectUsage(running, snap({ gcode_state: "FAILED", mc_percent: 42 }, jobFilament(50)));
  assert.deepEqual([failed?.grams, failed?.estimated], [21, true]);
  for (const percent of [0, null]) {
    assert.equal(detectUsage(running, snap({ gcode_state: "FAILED", mc_percent: percent }, jobFilament())), null);
  }

  const two = jobFilament();
  two.filaments.push({ id: 2, type: "PLA", color: "#FF0000", used_g: 3 });
  assert.equal(detectUsage(running, snap({}, two)), null);
  assert.equal(detectUsage(running, snap()), null);
  for (const before of ["IDLE", "FINISH", "FAILED"]) {
    assert.equal(detectUsage(snap({ gcode_state: before }), snap({}, jobFilament())), null, before);
  }
  assert.equal(detectUsage(null, snap({}, jobFilament())), null);
});

test("AIDE向けの応答は、online のときだけ現在値を返し、造形の識別子を出さない", () => {
  const { record } = post(null, { gcode_state: "RUNNING" }, NOW, jobFilament());
  const online = buildReadResponse(record, after(30));
  assert.deepEqual([online.online, online.stale, online.printer?.state, online.lastKnown], [true, false, "printing", null]);
  assert.equal(online.lastUpdateAt, "2026-09-21T12:00:00+09:00");
  assert.ok(!JSON.stringify(online).includes("jobKey"));

  const stale = buildReadResponse(record, after(STALE_SECONDS + 1));
  assert.deepEqual([stale.connection, stale.stale, stale.printer], ["collector_stale", true, null]);
  assert.equal(stale.lastKnown?.state, "printing");
  const none = buildReadResponse(null, NOW);
  assert.deepEqual([none.configured, none.connection, none.lastUpdateAt], [false, "no_data", null]);
});

test("印刷の終わりは、接続と受信が続いていたときだけ、その印刷のものとして残す", () => {
  const printKey = "a".repeat(32);
  const send = (previous: PrinterRecord | null, state: string | null, at: number, observed = at) =>
    applyPost(
      previous,
      {
        connected: state !== null,
        report: state && report({ gcode_state: state, mc_percent: 50 }),
        lastMessageAt: after(observed).toISOString(),
        printKey: state === "RUNNING" ? printKey : null,
      } as Parameters<typeof applyPost>[1],
      after(at),
    ).record;
  const running = send(null, "RUNNING", 0);
  assert.deepEqual(send(running, "FAILED", 30).ended, { printKey, state: "failed" });
  assert.deepEqual(send(running, "FINISH", 30).ended, { printKey, state: "finished" });
  // 終わったあとの受信でも残る
  assert.deepEqual(send(send(running, "FAILED", 30), "FAILED", 90).ended, { printKey, state: "failed" });
  // プリンターとの接続が切れていた
  assert.equal(send(send(running, null, 30), "FAILED", 60).ended, null);
  // 接続したまま、プリンターからの受信だけが途切れていた
  const silent = send(send(running, "RUNNING", 100, 0), "RUNNING", 200, 0);
  assert.equal(send(silent, "FAILED", 210).ended, null);
});
