/**
 * 実DBを使うテスト。`SETS_TEST_DATABASE_URL` を渡したときだけ動く（作品を全部消すので、
 * `_test` で終わる専用のDBを使う）。
 */
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { mergeWorks } from "./merge.ts";
import { addToSet, removeFromSet } from "./sets.ts";

const url = process.env.SETS_TEST_DATABASE_URL;
const options = { skip: url ? false : "SETS_TEST_DATABASE_URL が無い" };

if (url && !new URL(url).pathname.endsWith("_test")) throw new Error("テスト用DBの名前は _test で終わらせる");

const prisma = url ? new PrismaClient({ datasourceUrl: url }) : null;

beforeEach(async () => {
  if (!prisma) return;
  await prisma.print.deleteMany();
  await prisma.workFile.deleteMany();
  await prisma.work.deleteMany();
});
after(() => prisma?.$disconnect());

const create = async (count: number) => {
  const ids: number[] = [];
  for (let index = 0; index < count; index++) {
    ids.push((await prisma!.work.create({ data: { name: `部品${index}` } })).id);
  }
  return ids;
};
const keys = async (ids: number[]) => {
  const works = await prisma!.work.findMany({ where: { id: { in: ids } } });
  return ids.map((id) => works.find((work) => work.id === id)?.setKey);
};

test("セットにする・外す。残り1点のセットは解消する", options, async () => {
  const [a, b, c] = await create(3);
  await addToSet(prisma!, a, [b]);
  await addToSet(prisma!, c, [a]);
  const [key] = await keys([a]);
  assert.deepEqual(await keys([a, b, c]), [key, key, key]);
  await removeFromSet(prisma!, c);
  assert.deepEqual(await keys([a, b, c]), [key, key, null]);
  await removeFromSet(prisma!, a);
  assert.deepEqual(await keys([a, b]), [null, null]);
});

test("別々のセットの作品は追加できず、統合するとセットがまとまる", options, async () => {
  const [a, b, c, d] = await create(4);
  await addToSet(prisma!, a, [b]);
  await addToSet(prisma!, c, [d]);
  await assert.rejects(addToSet(prisma!, a, [c]), /別のセット/);
  await mergeWorks(prisma!, a, c);
  const [key] = await keys([a]);
  assert.deepEqual(await keys([a, b, d]), [key, key, key]);
});

test("2点のセットの相手と統合すると、セットは解消する", options, async () => {
  const [a, b] = await create(2);
  await addToSet(prisma!, a, [b]);
  await mergeWorks(prisma!, a, b);
  assert.deepEqual(await keys([a]), [null]);
});

test("仕分けの違う作品を統合すると、未整理に戻る", options, async () => {
  const [a, b, c] = await create(3);
  await prisma!.work.updateMany({ where: { id: { in: [b, c] } }, data: { keep: "discard" } });
  await mergeWorks(prisma!, b, c);
  assert.equal((await prisma!.work.findUnique({ where: { id: b } }))?.keep, "discard");
  await mergeWorks(prisma!, a, b);
  assert.equal((await prisma!.work.findUnique({ where: { id: a } }))?.keep, null);
});
