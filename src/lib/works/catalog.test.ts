import assert from "node:assert/strict";
import { test } from "node:test";
import { listZipEntries } from "../drive/zip-entries.ts";
import {
  acceptsRendered,
  isStoredFor,
  isThumbnailCurrent,
  needsRedraw,
  renderedKeyOf,
  sourceKeyOf,
  filterWorks,
  isPrinted,
  summarizeFiles,
  mergeFields,
  createdAtOf,
  sortFiles,
  sortWorks,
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
  assert.equal(acceptsRendered(threeMf, threeMf, null), false);
  assert.equal(acceptsRendered(threeMf, threeMf, stored("1:old", 0)), false);
  assert.equal(acceptsRendered(threeMf, threeMf, stored("1:new", 0)), true);
  assert.equal(acceptsRendered(threeMf, threeMf, stored("1:new", 1)), false);
  const stl = { ...source, type: "stl" };
  assert.equal(acceptsRendered(stl, stl, null), true);
  assert.equal(acceptsRendered(stl, stl, stored("1:old", 1)), true);
  assert.equal(acceptsRendered(stl, stl, stored("1:new", 1)), false);
});

test("画像の無い3MFの代わりに描いたSTLが変わったら、描き直す", () => {
  const threeMf = { id: 1, md5: "a".repeat(32), type: "3mf" };
  const before = { id: 2, md5: "b".repeat(32) };
  const after = { id: 2, md5: "c".repeat(32) };
  const drawn = { sourceKey: renderedKeyOf(threeMf, before), data: new Uint8Array(1) };
  assert.equal(isStoredFor(drawn.sourceKey, threeMf), true);
  assert.equal(isThumbnailCurrent(threeMf, before, drawn), true);
  assert.equal(acceptsRendered(threeMf, before, drawn), false);
  assert.equal(isThumbnailCurrent(threeMf, after, drawn), false);
  assert.equal(acceptsRendered(threeMf, after, drawn), true);
  // 3MFの中の画像は、STLが変わっても描き直さない
  const embedded = { sourceKey: sourceKeyOf(threeMf), data: new Uint8Array(1) };
  assert.equal(isThumbnailCurrent(threeMf, after, embedded), true);
  // 保存先の列は64文字まで
  const longest = 2147483647;
  assert.ok(renderedKeyOf({ ...threeMf, id: longest }, { ...before, id: longest - 1 }).length <= 64);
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

test("一覧は、古い画像が返る場合だけ描き直す", () => {
  const stl = { id: 1, md5: "new", type: "stl" };
  assert.equal(needsRedraw(stl, stl, null), false);
  assert.equal(needsRedraw(stl, stl, "1:new"), false);
  assert.equal(needsRedraw(stl, stl, "1:old"), true);
  const threeMf = { id: 2, md5: "new", type: "3mf" };
  const drawn = { id: 3, md5: "b" };
  assert.equal(needsRedraw(threeMf, drawn, renderedKeyOf(threeMf, drawn)), false);
  // 表示するファイルが変わった
  assert.equal(needsRedraw(threeMf, drawn, renderedKeyOf(threeMf, { id: 3, md5: "a" })), true);
  // 3MF自体が変わった直後は、サーバーが中の画像を取り出す
  assert.equal(needsRedraw(threeMf, drawn, "2:old"), false);
});

test("リストの値は、全ファイルの印刷をまとめ、現存するファイルの更新日を使う", () => {
  const day = (value: string) => new Date(`2026-${value}T12:00:00+09:00`);
  const files = [
    { present: true, modifiedAt: day("03-01"), prints: [{ startedAt: day("04-01"), endedAt: null, undated: false }] },
    { present: false, modifiedAt: day("09-01"), prints: [
      { startedAt: day("05-01"), endedAt: day("05-02"), undated: false },
      { startedAt: day("12-01"), endedAt: day("12-01"), undated: true },
    ] },
  ];
  assert.deepEqual(summarizeFiles(files), {
    createdAt: day("03-01"),
    lastPrintedAt: day("05-02"),
    printCount: 3,
    updatedAt: day("03-01"),
  });
  assert.deepEqual(summarizeFiles([]), { createdAt: null, lastPrintedAt: null, printCount: 0, updatedAt: null });
});

test("手のチェックか完了した記録があれば印刷済み", () => {
  assert.equal(isPrinted(false, 0), false);
  assert.equal(isPrinted(true, 0), true);
  assert.equal(isPrinted(false, 1), true);
});

test("作成日はドライブの作成日時を使い、無ければ更新日で代用する", () => {
  const modifiedAt = new Date("2026-03-01");
  const driveCreatedAt = new Date("2026-01-01");
  assert.equal(createdAtOf({ modifiedAt, driveCreatedAt }), driveCreatedAt);
  assert.equal(createdAtOf({ modifiedAt, driveCreatedAt: null }), modifiedAt);
});

test("作品は作成日の新しい順か、名前順に並べる", () => {
  const works = [
    { id: 1, name: "箱10", createdAt: 1 },
    { id: 2, name: "箱2", createdAt: 3 },
    { id: 3, name: "蓋", createdAt: null },
  ];
  assert.deepEqual(sortWorks(works, "created").map((work) => work.id), [2, 1, 3]);
  assert.deepEqual(sortWorks(works, "name").map((work) => work.id), [3, 2, 1]);
});

test("ファイルは現存するものを先に、作成日の新しい順に並べる", () => {
  const file = (id: number, present: boolean, created: string, modified: string) => ({
    id,
    type: "stl",
    md5: null,
    present,
    driveCreatedAt: new Date(created),
    modifiedAt: new Date(modified),
  });
  const files = [
    file(1, true, "2026-01-01", "2026-09-01"),
    file(2, true, "2026-05-01", "2026-05-01"),
    file(3, false, "2026-08-01", "2026-08-01"),
  ];
  assert.deepEqual(sortFiles(files).map((item) => item.id), [2, 1, 3]);
});
