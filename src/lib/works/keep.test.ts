import assert from "node:assert/strict";
import { test } from "node:test";
import { discardNotes, isHidden, keepOf, mergeKeep } from "./keep.ts";

test("知らない値は未整理として扱い、しまう・消すだけを隠す", () => {
  assert.equal(keepOf("shelved"), "shelved");
  assert.equal(keepOf("other"), null);
  assert.deepEqual([null, "keep", "shelved", "discard"].map((value) => isHidden(keepOf(value))), [false, false, true, true]);
});

test("統合では、仕分けが同じときだけ引き継ぐ", () => {
  assert.equal(mergeKeep("discard", "discard"), "discard");
  assert.equal(mergeKeep(null, "discard"), null);
  assert.equal(mergeKeep("discard", "keep"), null);
});

const work = (id: number, path: string, extra: { keep?: string; setKey?: number; present?: boolean } = {}) => ({
  id,
  name: `作品${id}`,
  keep: extra.keep ?? null,
  setKey: extra.setKey ?? null,
  files: [{ path, type: path.slice(path.lastIndexOf(".") + 1), present: extra.present ?? true }],
});

test("消す予定でない組立が同じフォルダにあれば知らせる（未整理の組立も含む）", () => {
  const part = work(1, "棚/部品/板.sldprt", { keep: "discard" });
  assert.match(discardNotes(part, [part, work(2, "棚/全体.sldasm")])[0], /作品2/);
  assert.deepEqual(discardNotes(part, [part, work(2, "棚/全体.sldasm", { keep: "discard" })]), []);
  assert.deepEqual(discardNotes(part, [part, work(2, "棚/全体.sldasm", { present: false })]), []);
  assert.deepEqual(discardNotes(part, [part, work(2, "箱/全体.sldasm")]), []);
  const stl = work(3, "棚/板.stl", { keep: "discard" });
  assert.deepEqual(discardNotes(stl, [stl, work(2, "棚/全体.sldasm")]), []);
});

test("セットの相手が消す予定でなければ知らせる", () => {
  const part = work(1, "蓋.stl", { keep: "discard", setKey: 1 });
  assert.match(discardNotes(part, [part, work(2, "箱.stl", { setKey: 1 })])[0], /作品2/);
  assert.deepEqual(discardNotes(part, [part, work(2, "箱.stl", { setKey: 1, keep: "discard" })]), []);
  assert.deepEqual(discardNotes(work(1, "蓋.stl"), [work(2, "箱.stl")]), []);
});
