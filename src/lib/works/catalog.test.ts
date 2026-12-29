import assert from "node:assert/strict";
import { test } from "node:test";
import { listZipEntries } from "../drive/zip-entries.ts";
import {
  acceptsRendered,
  filterWorks,
  mergeFields,
  parseWorkFields,
  pickThumbnailSource,
  pickViewFile,
  WorkError,
} from "./catalog.ts";
import { sample3mf } from "./dev-files.ts";
import { extract3mfImage } from "./thumbnail-image.ts";

const work = { name: "サンプルの箱", category: "サンプル", purpose: "小物を入れる", memo: null, printed: false };
const all = { query: "", category: null, print: "all" as const };

test("検索は全語の一致で、分類と印刷状況も絞る", () => {
  const works = [work, { ...work, name: "ABC フック", category: "", printed: true }];
  assert.deepEqual(filterWorks(works, { ...all, query: "ａｂｃ　小物" }), [works[1]]);
  assert.deepEqual(filterWorks(works, { ...all, category: "" }), [works[1]]);
  assert.deepEqual(filterWorks(works, { ...all, print: "unprinted" }), [works[0]]);
  assert.deepEqual(filterWorks(works, { ...all, query: "無い語" }), []);
});

const file = (id: number, type: string, day: number, extra: { present?: boolean; sliced?: boolean } = {}) => ({
  id,
  type,
  md5: null,
  present: true,
  sliced: false,
  modifiedAt: new Date(2026, 0, day),
  ...extra,
});

test("サムネイルは現存する新しい3MF、無ければSTLから作る", () => {
  const files = [file(1, "3mf", 1), file(2, "3mf", 2, { present: false }), file(3, "stl", 3)];
  assert.equal(pickThumbnailSource(files)?.id, 1);
  assert.equal(pickThumbnailSource(files.slice(1))?.id, 3);
  assert.equal(pickThumbnailSource([file(4, "sldprt", 1)]), null);
});

test("描いた画像は、3MFに画像が無いと確かめた後か、STLが変わった後だけ保存する", () => {
  const source = { id: 1, md5: "new" };
  const stored = (sourceKey: string, length: number) => ({ sourceKey, data: new Uint8Array(length) });
  const threeMf = { ...source, type: "3mf" };
  assert.equal(acceptsRendered(threeMf, null), false);
  assert.equal(acceptsRendered(threeMf, stored("1:old", 0)), false);
  assert.equal(acceptsRendered(threeMf, stored("1:new", 0)), true);
  assert.equal(acceptsRendered(threeMf, stored("1:new", 1)), false);
  const stl = { ...source, type: "stl" };
  assert.equal(acceptsRendered(stl, null), true);
  assert.equal(acceptsRendered(stl, stored("1:old", 1)), true);
  assert.equal(acceptsRendered(stl, stored("1:new", 1)), false);
});

test("3D表示はスライス済みの3MFを後回しにする", () => {
  const sliced = file(1, "3mf", 2, { sliced: true });
  assert.equal(pickViewFile([sliced, file(2, "stl", 1)])?.id, 2);
  assert.equal(pickViewFile([sliced])?.id, 1);
});

test("編集の値は空欄をnullにし、httpでないリンクと空の作品名を断る", () => {
  const form: Record<string, string> = { name: " 箱 ", memo: "", buildsUrl: "https://example.com/a", printed: "on" };
  const fields = parseWorkFields((key) => form[key] ?? null);
  assert.equal(fields.name, "箱");
  assert.equal(fields.memo, null);
  assert.equal(fields.printed, true);
  assert.throws(() => parseWorkFields((key) => ({ ...form, buildsUrl: "javascript:alert(1)" })[key]), WorkError);
  assert.throws(() => parseWorkFields((key) => ({ ...form, name: " " })[key]), WorkError);
});

test("統合では残る側を優先し、空欄だけを補う", () => {
  const empty = { purpose: null, dimensions: null, buildsUrl: null, memo: null, printed: false };
  const merged = mergeFields({ ...empty, memo: "残る" }, { ...empty, memo: "消える", purpose: "用途", printed: true });
  assert.deepEqual(merged, { ...empty, memo: "残る", purpose: "用途", printed: true });
});

test("3MFの中の画像を部分取得で取り出せる", async () => {
  const data = sample3mf();
  const read = async (start: number, end: number) => data.subarray(start, end + 1);
  assert.ok((await listZipEntries(data.length, read)).includes("3D/3dmodel.model"));
  const image = await extract3mfImage(data.length, read);
  assert.equal(image?.subarray(1, 4).toString(), "PNG");
});
