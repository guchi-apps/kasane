/**
 * 実DBを使うテスト。`PRINTER_TEST_DATABASE_URL` を渡したときだけ動く（中身を全部消すので、
 * `_test` で終わる専用のDBを使う。`store.db.test.ts`（フィラメント）とは別のDBにする）。
 */
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { addSpool } from "../filament/ops.ts";
import { createFilamentStore } from "../filament/store.ts";
import { createPushService, type PushMessage } from "../push/notices.ts";
import type { PushResult } from "../push/send.ts";
import { addPhoto } from "../results/photos.ts";
import { MAX_PHOTOS_PER_PRINT } from "../results/results.ts";
import { createCommandStore } from "./command-store.ts";
import { createPrinterStore } from "./store.ts";

const url = process.env.PRINTER_TEST_DATABASE_URL;
const options = { skip: url ? false : "PRINTER_TEST_DATABASE_URL が無い" };

if (url && !new URL(url).pathname.endsWith("_test")) throw new Error("テスト用DBの名前は _test で終わらせる");

const prisma = url ? new PrismaClient({ datasourceUrl: url }) : null;
const filament = prisma && createFilamentStore(prisma);
const printer = prisma && filament && createPrinterStore(prisma, filament);

beforeEach(async () => {
  if (!prisma) return;
  await prisma.printNotice.deleteMany();
  await prisma.pushSubscription.deleteMany();
  await prisma.print.deleteMany();
  await prisma.printCommand.deleteMany();
  await prisma.workFile.deleteMany();
  await prisma.work.deleteMany();
  await prisma.filamentSpool.deleteMany();
  await prisma.appSetting.deleteMany();
});
after(() => prisma?.$disconnect());

/** `send()` が既定で使う印刷の番号 */
const KEY = "a".repeat(32);
let clock = Date.parse("2026-09-21T12:00:00+09:00");

function send(state: string, percent: number, { jobKey = "benchy@1" as string | null, seconds = 30, error = 0, printKey = KEY } = {}) {
  clock += seconds * 1000;
  return printer!.ingest(
    {
      connected: true,
      report: { gcode_state: state, mc_percent: percent, subtask_name: "benchy", print_error: error },
      jobFilament: jobKey && { job_key: jobKey, name: "benchy", filaments: [{ id: 1, used_g: 50 }] },
      printKey,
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

/** 端末を1台登録し、送った内容を集める */
async function device(reply: () => PushResult = () => "sent") {
  const sent: PushMessage[] = [];
  const service = createPushService(prisma!, async (_target, payload) => {
    sent.push(JSON.parse(payload));
    return reply();
  });
  await service.subscribe({ endpoint: "https://push.example.com/1", p256dh: "p", auth: "a" });
  return { sent, service, deliver: () => service.deliver(new Date(clock)) };
}

test("同じ印刷の完了の通知は1回だけ", options, async () => {
  const { sent, deliver } = await device();
  await send("RUNNING", 50);
  await deliver();
  assert.deepEqual(sent, []);
  await send("FINISH", 100);
  // 続けて受信しても、同時に送ろうとしても、造形が届き直しても増えない
  await Promise.all([deliver(), deliver()]);
  await send("FINISH", 100);
  await send("RUNNING", 50);
  await send("FINISH", 100);
  await deliver();
  const first = await prisma!.print.findFirstOrThrow({ orderBy: { id: "asc" } });
  assert.deepEqual(sent.map(({ title, body, path }) => [title, body, path]), [
    ["印刷が終わりました", "benchy", `/prints/${first.id}`],
  ]);
  // 刷り直しは別の印刷
  await send("RUNNING", 10, { jobKey: "benchy@2" });
  await send("FINISH", 100, { jobKey: "benchy@2" });
  await deliver();
  assert.equal(sent.length, 2);
});

test("エラーは同じ印刷の同じコードで1回、停止と同時なら停止の1通にまとめる", options, async () => {
  const { sent, deliver } = await device();
  const [a, b] = [0x03004001, 0x05008002];
  await send("RUNNING", 10);
  for (const error of [a, a, 0, a, b]) await send("PAUSE", 20, { error });
  await deliver();
  assert.deepEqual(sent.map((message) => message.body), ["benchy・0300_4001", "benchy・0500_8002"]);
  await send("RUNNING", 30);
  await send("FAILED", 42, { error: 0x07001000 });
  await deliver();
  assert.deepEqual(sent.slice(2).map(({ title, body }) => [title, body]), [
    ["印刷が停止しました（42%）", "benchy・0700_1000"],
  ]);
});

test("終わりが知らせ済みでも新しいエラーは送り、届き直した同じエラーは送らない", options, async () => {
  const { sent, deliver } = await device();
  const [a, b] = [0x03004001, 0x05008002];
  for (const error of [a, a, b]) {
    await send("RUNNING", 30);
    await send("FAILED", 42, { error });
    await deliver();
  }
  assert.deepEqual(sent.map(({ title, body }) => [title, body]), [
    ["印刷が停止しました（42%）", "benchy・0300_4001"],
    ["プリンターでエラーが出ています", "benchy・0500_8002"],
  ]);
});

test("造形の識別子が途中で届いても、同じエラーは1回だけ", options, async () => {
  const { sent, deliver } = await device();
  const error = 0x03004001;
  await send("RUNNING", 10, { jobKey: null });
  await send("PAUSE", 20, { jobKey: null, error });
  await send("RUNNING", 20);
  await send("PAUSE", 20, { error });
  await deliver();
  assert.equal(sent.length, 1);
});

test("写真を同時に送っても、枚数と合計容量の上限を超えない", options, async () => {
  const create = () => prisma!.print.create({ data: { jobName: "benchy", status: "finished", startedAt: new Date(clock) } });
  const [a, b, c] = [await create(), await create(), await create()];
  const data = new Uint8Array(10);
  const saved = (results: string[]) => results.filter((result) => result === "saved").length;
  const many = await Promise.all(Array.from({ length: MAX_PHOTOS_PER_PRINT + 3 }, () => addPhoto(prisma!, a.id, data)));
  assert.equal(saved(many), MAX_PHOTOS_PER_PRINT);
  assert.equal(await prisma!.printPhoto.count(), MAX_PHOTOS_PER_PRINT);
  // 残り1枚分の容量へ、別々の印刷から同時に送る
  const max = (MAX_PHOTOS_PER_PRINT + 1) * data.length;
  const total = await Promise.all([b, c].map((print) => addPhoto(prisma!, print.id, data, max)));
  assert.deepEqual(total.sort(), ["saved", "total_full"]);
  assert.equal(await addPhoto(prisma!, c.id + 1000, data), "not_found");
});

test("収集が止まっていた間に終わった印刷と、古い未送信は知らせない", options, async () => {
  const { sent, deliver } = await device();
  await send("RUNNING", 50);
  await send("FINISH", 100, { seconds: 600 });
  await deliver();
  await send("RUNNING", 10, { jobKey: "benchy@2" });
  await send("FINISH", 100, { jobKey: "benchy@2" });
  clock += 2 * 3_600_000;
  await deliver();
  assert.deepEqual(sent, []);
});

test("断られたら送り直し、届いたか分からなければ送り直さず、失効した端末は消す", options, async () => {
  let reply: PushResult = "failed";
  const { sent, deliver } = await device(() => reply);
  const finish = async (jobKey: string) => {
    await send("RUNNING", 10, { jobKey });
    await send("FINISH", 100, { jobKey });
  };
  await finish("benchy@1");
  await deliver();
  reply = "unknown";
  await deliver();
  await deliver();
  assert.equal(sent.length, 2);
  reply = "gone";
  await finish("benchy@2");
  await deliver();
  assert.equal(await prisma!.pushSubscription.count(), 0);
});

test("手で登録した過去の印刷は、最近の印刷に混ぜない", options, async () => {
  const day = new Date("2026-08-15T12:00:00+09:00");
  await prisma!.print.create({
    data: { jobName: "サンプルの箱", status: "finished", startedAt: day, endedAt: day, manual: true },
  });
  assert.deepEqual(await printer!.recentPrints(), []);
});

/** 待機中のプリンターと使用中の PLA を用意して、開始の指示を作れるようにする */
async function idle() {
  await filament!.update((document) => addSpool(document, { name: "PLA", material: "PLA" }));
  await send("IDLE", 0, { jobKey: null });
  const work = await prisma!.work.create({ data: { name: "作品" } });
  const file = await prisma!.workFile.create({
    data: { workId: work.id, driveFileId: "a", path: "別名.gcode.3mf", type: "3mf", size: 1, modifiedAt: new Date() },
  });
  const commands = createCommandStore(prisma!, filament!, printer!.read);
  const request = { fileId: file.id, jobName: "benchy", md5: "0".repeat(32), size: BigInt(1), material: "PLA" };
  await commands.markSeen(later(0));
  return { commands, request, file };
}
const later = (seconds: number) => new Date(clock + seconds * 1000);

test("指示は1回だけ渡り、二重の開始は作れない", options, async () => {
  const { commands, request } = await idle();
  const results = await Promise.allSettled([
    commands.createStart(request, 0, later(0)),
    commands.createStart(request, 0, later(0)),
  ]);
  assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
  const claimed = await Promise.all([commands.claim(later(1)), commands.claim(later(1))]);
  assert.equal(claimed.filter(Boolean).length, 1);
  assert.equal(await commands.claim(later(2)), null);
});

test("指示の受け取りが止まっていると開始できず、再開すれば開始できる", options, async () => {
  const { commands, request } = await idle();
  assert.equal(await commands.receiving(later(59)), true);
  await send("IDLE", 0, { jobKey: null });
  assert.equal(await commands.receiving(later(60)), false);
  await assert.rejects(commands.createStart(request, 0, later(60)), /受け取っていません/);
  await commands.markSeen(later(61));
  const command = await commands.createStart(request, 0, later(62));
  // 受け取った指示の実行中は取りに来ないので、途切れとは扱わない
  await commands.claim(later(63));
  assert.equal(await commands.receiving(later(150)), true);
  await commands.result(command.id, "failed", "失敗", later(151));
  assert.equal(await commands.receiving(later(151)), false);
});

test("期限を過ぎた指示は渡さず、開始も許可しない", options, async () => {
  const { commands, request } = await idle();
  await commands.createStart(request, 0, later(0));
  assert.equal(await commands.claim(later(120)), null);
  assert.equal((await commands.latest("start", later(120)))?.phase, "expired");

  await send("IDLE", 0, { jobKey: null });
  const second = await commands.createStart(request, 0, later(120));
  assert.ok(await commands.claim(later(121)));
  assert.deepEqual(await commands.go(second.id, later(240)), { ok: false, reason: "指示の期限（2分）が過ぎました" });
});

test("取り消した指示と、状態が分からなくなった指示は開始を許可しない", options, async () => {
  const { commands, request } = await idle();
  const first = await commands.createStart(request, 0, later(0));
  assert.ok(await commands.claim(later(1)));
  assert.equal(await commands.cancel(first.id), true);
  assert.equal((await commands.go(first.id, later(2))).ok, false);

  const second = await commands.createStart(request, 0, later(3));
  assert.ok(await commands.claim(later(4)));
  await printer!.ingest({ connected: false }, later(5));
  assert.equal((await commands.go(second.id, later(6))).ok, false);
});

test("アプリから始めた印刷は指示のファイルに結び、使用量を1回だけ引く", options, async () => {
  const { commands, request, file } = await idle();
  const command = await commands.createStart(request, 0, later(0));
  await commands.claim(later(1));
  assert.deepEqual(await commands.go(command.id, later(2)), { ok: true });
  assert.equal(await commands.result(command.id, "sent", null, later(3)), true);
  await send("PREPARE", 0);
  assert.equal((await commands.latest("start", later(0)))?.phase, "done");
  await send("RUNNING", 40);
  await send("FINISH", 100);
  await send("FINISH", 100);
  const prints = await prisma!.print.findMany();
  assert.deepEqual([prints.length, prints[0].fileId], [1, file.id]);
  assert.equal(await prisma!.filamentUsage.count(), 1);
});

test("停止は印刷中でなくなったら完了にする", options, async () => {
  const { commands } = await idle();
  await assert.rejects(commands.createStop(KEY, later(0)));
  await send("RUNNING", 10);
  const stop = await commands.createStop(KEY, later(0));
  assert.equal((await commands.createStop(KEY, later(0))).id, stop.id, "二重に作らない");
  await commands.claim(later(1));
  await commands.result(stop.id, "sent", null, later(2));
  await send("FAILED", 10);
  assert.equal((await commands.latest("stop", later(0)))?.phase, "done");
});

test("停止の指示は、そのとき動いている印刷の番号を持つ", options, async () => {
  const { commands } = await idle();
  const [first, second] = ["1".repeat(32), "2".repeat(32)];
  await send("RUNNING", 90, { printKey: first });
  const stop = await commands.createStop(first, later(0));
  assert.equal((await commands.claim(later(1)))?.printKey, first);
  // 同じ名前の次の印刷への指示は、前の指示とは別に作る
  await send("RUNNING", 1, { printKey: second });
  // 前の印刷で確認を出したままなら、次の印刷は止めない
  await assert.rejects(commands.createStop(first, later(0)), /確認した印刷と同じか/);
  const next = await commands.createStop(second, later(0));
  assert.notEqual(next.id, stop.id);
  assert.equal(next.printKey, second);
  // 番号が分からない印刷には出さない
  await send("RUNNING", 2, { printKey: "" });
  await assert.rejects(commands.createStop(null, later(0)), /見分けられません/);
});

test("停止の報告が届かなければ、止まったのを受信しても完了にせず、期限後は要確認", options, async () => {
  const { commands } = await idle();
  await send("RUNNING", 10);
  await commands.createStop(KEY, later(0));
  await commands.claim(later(1));
  await send("FAILED", 10);
  assert.equal((await commands.latest("stop", later(0)))?.phase, "transferring");
  assert.equal((await commands.latest("stop", later(120)))?.phase, "needs_check");
});

test("停止を送る前に印刷が自然に終わったら、完了ではなく収集の失敗の報告を残す", options, async () => {
  const { commands } = await idle();
  await send("RUNNING", 99);
  const stop = await commands.createStop(KEY, later(0));
  await commands.claim(later(1));
  await send("FINISH", 100);
  assert.notEqual((await commands.latest("stop", later(0)))?.phase, "done");
  assert.equal(await commands.result(stop.id, "failed", "動いていません", later(1)), true);
  await send("FINISH", 100);
  const latest = await commands.latest("stop", later(0));
  assert.deepEqual([latest?.phase, latest?.message], ["failed", "動いていません"]);
});

test("止まった状態が停止の報告より先に届いても、次の受信で完了にする", options, async () => {
  const { commands } = await idle();
  await send("RUNNING", 10);
  const stop = await commands.createStop(KEY, later(0));
  await commands.claim(later(1));
  await send("FAILED", 10);
  await commands.result(stop.id, "sent", null, later(1));
  await send("FAILED", 10, { seconds: 60 });
  assert.equal((await commands.latest("stop", later(0)))?.phase, "done");
});

for (const report of ["sent", "unknown"] as const) {
  for (const reportFirst of [true, false]) {
    const order = reportFirst ? "報告が先" : "終わりが先";
    for (const [end, phase] of [["FAILED", "done"], ["FINISH", "failed"]] as const) {
      test(`停止の結果は印刷の終わり方で決める（${report}・${order}・${end}）`, options, async () => {
        const { commands } = await idle();
        await send("RUNNING", 50);
        const stop = await commands.createStop(KEY, later(0));
        await commands.claim(later(1));
        if (reportFirst) await commands.result(stop.id, report, null, later(2));
        // 終わった印刷の番号は届かない
        await send(end, 50, { printKey: "" });
        if (!reportFirst) await commands.result(stop.id, report, null, later(2));
        await send(end, 50, { printKey: "", seconds: 60 });
        assert.equal((await commands.latest("stop", later(0)))?.phase, phase);
      });
    }
  }
}

test("終わり方が分からない停止は要確認のままで、次の印刷の終わりを結果にしない", options, async () => {
  const { commands } = await idle();
  const [first, second] = ["1".repeat(32), "2".repeat(32)];
  await send("RUNNING", 50, { printKey: first });
  const stop = await commands.createStop(first, later(0));
  await commands.claim(later(1));
  await commands.result(stop.id, "sent", null, later(2));
  // 受信が途切れたあいだに終わった
  await send("FAILED", 50, { printKey: "", seconds: 600 });
  assert.equal((await commands.latest("stop", later(0)))?.phase, "needs_check");
  await send("RUNNING", 1, { printKey: second });
  await send("FAILED", 5, { printKey: "" });
  assert.equal((await commands.latest("stop", later(0)))?.phase, "needs_check");
});

for (const reported of [true, false]) {
  test(`要確認になった開始は、同じ名前の別の印刷が始まっても完了にしない（報告${reported ? "あり" : "なし"}）`, options, async () => {
    // 開始待ちは、報告があれば送ってから2分、無ければ指示の期限（2分）からさらに2分
    const limit = reported ? 122 : 240;
    for (const [seconds, phase] of [[limit - 1, "done"], [limit, "needs_check"]] as const) {
      const { commands, request, file } = await idle();
      const start = await commands.createStart(request, 0, later(0));
      await commands.claim(later(1));
      assert.deepEqual(await commands.go(start.id, later(1)), { ok: true });
      if (reported) await commands.result(start.id, "sent", null, later(2));
      // 受信は途切れさせない
      await send("IDLE", 0, { jobKey: null, seconds: 100 });
      await send("RUNNING", 1, { seconds: seconds - 100 });
      assert.equal((await commands.latest("start", later(0)))?.phase, phase);
      // 指示のファイルは名前が違うので、名前の照合では結ばれない
      const [print] = await printer!.recentPrints();
      assert.equal(print.fileId, phase === "done" ? file.id : null);
      await prisma!.print.deleteMany();
      await prisma!.printCommand.deleteMany();
      await prisma!.workFile.deleteMany();
      await prisma!.filamentSpool.deleteMany();
      await prisma!.appSetting.deleteMany();
    }
  });
}

test("プレートを確かめたあとや指示のあとに別の印刷があれば、開始しない", options, async () => {
  const { commands, request } = await idle();
  const confirmed = await commands.lastPrintId();
  await send("RUNNING", 50);
  await send("FINISH", 100);
  // 受信で時計が進むので、収集が指示を取りに来ていることを改めて記録する
  await commands.markSeen(later(0));
  await assert.rejects(commands.createStart(request, confirmed, later(0)), /別の印刷がありました/);
  await assert.rejects(commands.createStart(request, Number.NaN, later(0)), /別の印刷がありました/);
  // 確かめ直せば出せる。手で登録した記録は数えない
  const latest = await commands.lastPrintId();
  await prisma!.print.create({
    data: { jobName: "手の記録", status: "finished", startedAt: later(0), endedAt: later(0), manual: true },
  });
  const start = await commands.createStart(request, latest, later(0));
  await commands.claim(later(1));
  await send("RUNNING", 50, { jobKey: "benchy@2", seconds: 20 });
  await send("FINISH", 100, { jobKey: "benchy@2", seconds: 20 });
  const result = await commands.go(start.id, later(1));
  assert.equal(result.ok, false);
  assert.match(result.ok ? "" : result.reason, /別の印刷がありました/);
});
