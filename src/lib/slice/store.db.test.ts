/**
 * 実DBを使うテスト。`SLICE_TEST_DATABASE_URL` を渡したときだけ動く（作品とファイルを全部消すので、
 * `_test` で終わる専用のDBを使う）。
 */
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { HEARTBEAT_LOST_MS, LOST_MS, slicePhase } from "./slice.ts";
import { createSliceStore, SliceError } from "./store.ts";

const url = process.env.SLICE_TEST_DATABASE_URL;
const options = { skip: url ? false : "SLICE_TEST_DATABASE_URL が無い" };

if (url && !new URL(url).pathname.endsWith("_test")) throw new Error("テスト用DBの名前は _test で終わらせる");

const prisma = url ? new PrismaClient({ datasourceUrl: url }) : null;
const store = prisma && createSliceStore(prisma);
const MD5 = "a".repeat(32);
const OPTIONS = { support: true, copies: 2, orient: false };
let fileId = 0;

beforeEach(async () => {
  if (!prisma) return;
  await prisma.workFile.deleteMany();
  await prisma.work.deleteMany();
  await prisma.appSetting.deleteMany();
  const work = await prisma.work.create({
    data: {
      name: "テスト",
      files: {
        create: { driveFileId: "f1", path: "箱.stl", type: "stl", md5: MD5, size: 1, modifiedAt: new Date(), sliced: false },
      },
    },
    include: { files: true },
  });
  fileId = work.files[0].id;
});
after(() => prisma?.$disconnect());

const done = (attempt: number) => ({
  attempt,
  ok: true as const,
  driveFileId: "result",
  md5: "b".repeat(32),
  bedTemp: 65,
  layerHeight: 0.2,
  usedG: 3,
  minutes: 10,
});

test("依頼は1回だけ渡し、古い番号の報告は受け付けない", options, async () => {
  await store!.request(fileId, OPTIONS, "PLA");
  const claimed = await store!.claim();
  assert.equal(claimed?.copies, 2);
  assert.equal(await store!.claim(), null);
  await assert.rejects(store!.request(fileId, OPTIONS, "PLA"), SliceError);

  // 返ってこない依頼は、時間がたてば依頼し直せる
  await store!.request(fileId, OPTIONS, "PLA", new Date(Date.now() + LOST_MS + 1000));
  assert.equal(await store!.report(claimed!.id, done(1)), false);
  await store!.claim();
  assert.equal(await store!.report(claimed!.id, done(2)), true);

  // 依頼し直しても、ドライブの置き場所は残して上書きさせる
  await store!.request(fileId, OPTIONS, "PETG");
  const again = await store!.claim();
  assert.equal(again?.driveFileId, "result");
  assert.equal(again?.md5, null);
});

test("失敗の報告に置き場所があれば残し、次の依頼で上書きさせる", options, async () => {
  await store!.request(fileId, OPTIONS, "PLA");
  const claimed = await store!.claim();
  await store!.report(claimed!.id, { attempt: 1, ok: false, message: "だめ", driveFileId: "result" });
  await store!.request(fileId, OPTIONS, "PLA");
  assert.equal((await store!.claim())?.driveFileId, "result");
});

test("依頼し直しを読んだ直後に受け取られたら、上書きしない", options, async () => {
  await store!.request(fileId, OPTIONS, "PLA");
  // 依頼し直す側が行を読んでから書くまでの間に、subpcの受け取りを挟む
  const racing = prisma!.$extends({
    query: {
      workFile: {
        async findFirst({ args, query }) {
          const found = await query(args);
          await store!.claim();
          return found;
        },
      },
    },
  });
  await assert.rejects(createSliceStore(racing as unknown as PrismaClient).request(fileId, OPTIONS, "PETG"), SliceError);
  const row = await prisma!.slice.findUniqueOrThrow({ where: { fileId } });
  assert.deepEqual([row.status, row.attempt, row.material], ["running", 1, "PLA"]);
});

test("処理中の応答は依頼ごとに残り、スライサーが取りに来続けても途切れが分かる", options, async () => {
  const start = new Date();
  await store!.request(fileId, OPTIONS, "PLA", start);
  const claimed = await store!.claim(start, false);
  assert.equal(await store!.progress(claimed!.id, 1, "slicing", start), true);
  assert.equal(await store!.progress(claimed!.id, 2, "saving", start), false);
  assert.deepEqual(await store!.slicer(start), { seenAt: start.getTime(), driveReady: false, busy: true });

  // 再起動したスライサーが次の依頼を取りに来ても、残された依頼の応答は新しくならない
  const later = new Date(start.getTime() + HEARTBEAT_LOST_MS + 1000);
  assert.equal(await store!.claim(later, true), null);
  assert.deepEqual(await store!.slicer(later), { seenAt: later.getTime(), driveReady: true, busy: false });
  const row = await prisma!.slice.findUniqueOrThrow({ where: { fileId } });
  assert.deepEqual([row.stage, slicePhase(row, MD5, later)], ["slicing", "lost"]);

  // 依頼し直すと、前の段階と応答を引き継がない
  await store!.request(fileId, OPTIONS, "PLA", later);
  const again = await prisma!.slice.findUniqueOrThrow({ where: { fileId } });
  assert.deepEqual([again.attempt, again.stage, again.heartbeatAt], [2, null, null]);

  // 応答しない古い版が受け取った依頼は、従来の時間で判定する
  await store!.claim(later);
  assert.equal((await prisma!.slice.findUniqueOrThrow({ where: { fileId } })).heartbeatAt, null);
});

test("依頼したあとに元のファイルが変わったら渡さない", options, async () => {
  await store!.request(fileId, OPTIONS, "PLA");
  await prisma!.workFile.update({ where: { id: fileId }, data: { md5: "c".repeat(32) } });
  assert.equal(await store!.claim(), null);
  assert.equal((await prisma!.slice.findUniqueOrThrow({ where: { fileId } })).status, "failed");
});

test("対応していない素材と、スプール未選択は断る", options, async () => {
  await assert.rejects(store!.request(fileId, OPTIONS, "ABS"), SliceError);
  await assert.rejects(store!.request(fileId, OPTIONS, null), SliceError);
});
