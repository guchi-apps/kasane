/**
 * 実DBを使うテスト。`PRINTER_TEST_DATABASE_URL` を渡したときだけ動く（中身を全部消すので、
 * `_test` で終わる専用のDBを使う。`store.db.test.ts`（フィラメント）とは別のDBにする）。
 */
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { addSpool } from "../filament/ops.ts";
import { createFilamentStore } from "../filament/store.ts";
import { createPrinterStore } from "./store.ts";

const url = process.env.PRINTER_TEST_DATABASE_URL;
const options = { skip: url ? false : "PRINTER_TEST_DATABASE_URL が無い" };

if (url && !new URL(url).pathname.endsWith("_test")) throw new Error("テスト用DBの名前は _test で終わらせる");

const prisma = url ? new PrismaClient({ datasourceUrl: url }) : null;
const filament = prisma && createFilamentStore(prisma);
const printer = prisma && filament && createPrinterStore(prisma, filament);

beforeEach(async () => {
  if (!prisma) return;
  await prisma.print.deleteMany();
  await prisma.workFile.deleteMany();
  await prisma.work.deleteMany();
  await prisma.filamentSpool.deleteMany();
  await prisma.appSetting.deleteMany();
});
after(() => prisma?.$disconnect());

let clock = Date.parse("2026-09-21T12:00:00+09:00");

function send(state: string, percent: number, { jobKey = "benchy@1" as string | null, seconds = 30 } = {}) {
  clock += seconds * 1000;
  return printer!.ingest(
    {
      connected: true,
      report: { gcode_state: state, mc_percent: percent, subtask_name: "benchy" },
      jobFilament: jobKey && { job_key: jobKey, name: "benchy", filaments: [{ id: 1, used_g: 50 }] },
    },
    new Date(clock),
  );
}

const addActive = () => filament!.update((document) => addSpool(document, { name: "サンプル PLA" }).id);
const usages = async () => (await filament!.read()).spools[0].usages.map((u) => [u.grams, u.source, u.note]);

test("完了で使用中のスプールから1回だけ引き、印刷を記録する", options, async () => {
  await addActive();
  await send("RUNNING", 50);
  assert.equal((await send("FINISH", 100)).filament, "recorded");
  await send("FINISH", 100);
  // 同じジョブが「印刷中 → 終了」として届き直しても引かない
  await send("RUNNING", 50);
  assert.equal((await send("FINISH", 100)).filament, "duplicate");
  assert.deepEqual(await usages(), [[50, "auto", "benchy"]]);
  const [, first] = await printer!.recentPrints();
  assert.deepEqual(
    [first.status, first.usedG, first.spoolName, first.usageKey, first.deduction],
    ["finished", 50, "サンプル PLA", "benchy@1", "recorded"],
  );
  // 同じファイルの刷り直し（キーが違う）は別の造形
  await send("RUNNING", 10, { jobKey: "benchy@2" });
  await send("FINISH", 100, { jobKey: "benchy@2" });
  assert.equal((await usages()).length, 2);
});

test("停止は進捗率で按分した概算", options, async () => {
  await addActive();
  await send("RUNNING", 30);
  await send("FAILED", 40);
  assert.deepEqual(await usages(), [[20, "auto_estimate", "benchy"]]);
  const [print] = await printer!.recentPrints();
  assert.deepEqual([print.status, print.progress, print.estimated], ["stopped", 40, true]);
});

test("スプールが無い・3MFが読めない印刷は、記録だけ残る", options, async () => {
  await send("RUNNING", 50);
  assert.equal((await send("FINISH", 100)).filament, "no_active_spool");
  await addActive();
  await send("RUNNING", 10, { jobKey: null });
  // 途中でキーが届いても行は増えない
  await send("RUNNING", 20, { jobKey: null });
  assert.equal((await send("FINISH", 100, { jobKey: null })).filament, undefined);
  const prints = await printer!.recentPrints();
  assert.deepEqual(prints.map((p) => [p.status, p.usedG]), [["finished", null], ["finished", null]]);
  assert.deepEqual(await usages(), []);
});

test("収集が止まっていた間に終わった印刷は、引かずに結果不明にする", options, async () => {
  await addActive();
  await send("RUNNING", 50);
  await send("FINISH", 100, { seconds: 600 });
  assert.deepEqual(await usages(), []);
  const [print] = await printer!.recentPrints();
  assert.deepEqual([print.status, print.endedAt], ["unknown", null]);
});

test("「取り出した」は完了・停止のときだけ", options, async () => {
  await send("RUNNING", 50);
  await printer!.acknowledge();
  assert.equal((await printer!.read())?.acknowledged, false);
  await send("FINISH", 100);
  await printer!.acknowledge();
  assert.equal((await printer!.read())?.acknowledged, true);
  await send("RUNNING", 1);
  assert.equal((await printer!.read())?.acknowledged, false);
});

const addFile = (workId: number, driveFileId: string, path: string, present = true) =>
  prisma!.workFile.create({
    data: { workId, driveFileId, path, type: "3mf", size: 1, modifiedAt: new Date(clock), present },
  });

test("同じ名前のファイルが1件なら結び付け、画面で選び直せる", options, async () => {
  const work = await prisma!.work.create({ data: { name: "サンプル" } });
  const file = await addFile(work.id, "test-1", "サンプル/benchy.gcode.3mf");
  // ドライブから消えたファイルは候補にしない
  await addFile(work.id, "test-2", "benchy.stl", false);
  await send("RUNNING", 10);
  let [print] = await printer!.recentPrints();
  assert.equal(print.fileId, file.id);
  assert.equal(print.file?.work.name, "サンプル");

  await printer!.setFile(print.id, null);
  // 続きの受信では、解除した結び付けを戻さない
  await send("RUNNING", 20);
  [print] = await printer!.recentPrints();
  assert.equal(print.fileId, null);

  assert.equal(await printer!.setFile(print.id, file.id), true);
  // 同じ値の保存は成功、無いファイル・記録は失敗
  assert.equal(await printer!.setFile(print.id, file.id), true);
  assert.equal(await printer!.setFile(print.id, file.id + 1000), false);
  assert.equal(await printer!.setFile(print.id + 1000, null), false);
  [print] = await printer!.recentPrints();
  assert.equal(print.fileId, file.id);
});

test("同じ名前のファイルが2件あれば空のまま", options, async () => {
  const work = await prisma!.work.create({ data: { name: "サンプル" } });
  await addFile(work.id, "test-1", "benchy.3mf");
  await addFile(work.id, "test-2", "benchy.stl");
  await send("RUNNING", 10);
  const [print] = await printer!.recentPrints();
  assert.equal(print.fileId, null);
});
