import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseFileName,
  planImport,
  type DriveEntry,
  type ExistingFile,
  type ExistingWork,
  type ImportPlan,
} from "./plan-import.ts";

type Store = { works: ExistingWork[]; files: ExistingFile[] };

const entry = (driveFileId: string, path: string, md5 = `md5-${driveFileId}`): DriveEntry => ({
  driveFileId,
  segments: path.split("/"),
  md5,
  size: 100,
  modifiedAt: new Date("2026-01-01T00:00:00Z"),
});

/** run-import.ts の反映と同じことをメモリ上で行う。 */
function apply(store: Store, plan: ImportPlan) {
  const ids = new Map<string, number>();
  for (const { key, name, category } of plan.newWorks) {
    const id = store.works.length + 1;
    store.works.push({ id, name, category, nameEdited: false, categoryEdited: false });
    ids.set(key, id);
  }
  for (const { work, data } of plan.creates) {
    const workId = "id" in work ? work.id : ids.get(work.key)!;
    store.files.push({ ...data, id: store.files.length + 1, workId, sliced: false });
  }
  for (const { id, data } of plan.updates) {
    Object.assign(store.files.find((file) => file.id === id)!, data);
  }
  for (const id of plan.missingIds) store.files.find((file) => file.id === id)!.present = false;
  for (const { id, ...data } of plan.workUpdates) {
    Object.assign(store.works.find((work) => work.id === id)!, data);
  }
}

function importInto(store: Store, entries: DriveEntry[]) {
  const plan = planImport(store.works, store.files, entries);
  apply(store, plan);
  return plan;
}

const INITIAL = [
  entry("a", "小物/箱_v1.stl"),
  entry("b", "小物/箱_v2.3mf"),
  entry("c", "照明/傘.f3d"),
];

function seeded(): Store {
  const store: Store = { works: [], files: [] };
  importInto(store, INITIAL);
  return store;
}

test("拡張子と末尾の版を除いて作品名にする", () => {
  assert.deepEqual(parseFileName("箱_v2.stl"), { stem: "箱", version: "v2" });
  assert.deepEqual(parseFileName("箱 V1.2.step"), { stem: "箱", version: "v1.2" });
  assert.deepEqual(parseFileName("箱_v2.gcode.3mf"), { stem: "箱", version: "v2" });
  assert.deepEqual(parseFileName("rev2.stl"), { stem: "rev2", version: null });
  assert.deepEqual(parseFileName("_v3.stl"), { stem: "_v3", version: null });
});

test("分類と名前でまとめ、対象外の拡張子と一時ファイルは取り込まない", () => {
  const store: Store = { works: [], files: [] };
  importInto(store, [
    ...INITIAL,
    entry("d", "小物/説明.pdf"),
    entry("e", "小物/~$箱.sldprt"),
    entry("f", "直下.STP"),
  ]);
  assert.equal(store.files.length, 4);
  assert.deepEqual(
    store.works.map((work) => `${work.category}:${work.name}`).sort(),
    [":直下", "小物:箱", "照明:傘"],
  );
});

test("2回続けて取り込んでも増えない", () => {
  const store = seeded();
  const plan = importInto(store, INITIAL);
  assert.deepEqual(plan, {
    newWorks: [],
    creates: [],
    updates: [],
    missingIds: [],
    workUpdates: [],
    arrivedWorkIds: [],
    sliceChecks: [],
  });
});

test("改名・移動はファイルIDで追い、直していない作品名と分類は追従する", () => {
  const store = seeded();
  importInto(store, [INITIAL[0], INITIAL[1], entry("c", "寝室/笠.f3d", "md5-c")]);
  assert.equal(store.files.length, 3);
  assert.equal(store.works.length, 2);
  assert.deepEqual(
    { name: store.works[1].name, category: store.works[1].category },
    { name: "笠", category: "寝室" },
  );
});

test("画面で直した作品名・分類は上書きせず、後から足した版も同じ作品に入る", () => {
  const store = seeded();
  Object.assign(store.works[0], {
    name: "道具箱",
    category: "収納",
    nameEdited: true,
    categoryEdited: true,
  });
  importInto(store, [...INITIAL, entry("d", "小物/箱_v3.step")]);
  assert.equal(store.works.length, 2);
  assert.equal(store.works[0].name, "道具箱");
  assert.equal(store.works[0].category, "収納");
  assert.equal(store.files.find((file) => file.driveFileId === "d")!.workId, 1);
});

test("一部のファイルだけ改名しても、作品名は変えない", () => {
  const store = seeded();
  importInto(store, [entry("a", "小物/蓋.stl", "md5-a"), INITIAL[1], INITIAL[2]]);
  assert.equal(store.works[0].name, "箱");
  assert.equal(store.files[0].workId, 1);
});

test("削除されたファイルは「見つからない」にして、記録は残す", () => {
  const store = seeded();
  const plan = importInto(store, [INITIAL[0], INITIAL[1]]);
  assert.deepEqual(plan.missingIds, [3]);
  assert.equal(store.files.length, 3);
  assert.equal(store.files[2].present, false);
  assert.equal(store.works.length, 2);
  assert.deepEqual(importInto(store, [INITIAL[0], INITIAL[1]]).missingIds, []);
});

test("作り直されたファイルは、後の回でもハッシュで照合して履歴をつなぐ", () => {
  const store = seeded();
  importInto(store, [INITIAL[0], INITIAL[1]]);
  importInto(store, [INITIAL[0], INITIAL[1], entry("new", "寝室/傘.f3d", "md5-c")]);
  assert.equal(store.files.length, 3);
  assert.equal(store.files[2].driveFileId, "new");
  assert.equal(store.files[2].present, true);
});

test("同じ場所に中身を変えて作り直されたファイルは、相対パスで照合する", () => {
  const store = seeded();
  importInto(store, [entry("a2", "小物/箱_v1.stl", "changed"), INITIAL[1], INITIAL[2]]);
  assert.equal(store.files.length, 3);
  assert.equal(store.files[0].driveFileId, "a2");
});

test("元が残っているコピーは、別のファイルとして増える", () => {
  const store = seeded();
  importInto(store, [...INITIAL, entry("copy", "照明/傘の控え.f3d", "md5-c")]);
  assert.equal(store.files.length, 4);
  assert.equal(store.files[2].driveFileId, "c");
});

test("更新されたファイルは行を増やさず書き換え、3MFはスライス判定をやり直す", () => {
  const store = seeded();
  const plan = importInto(store, [INITIAL[0], entry("b", "小物/箱_v2.3mf", "changed"), INITIAL[2]]);
  assert.equal(plan.updates.length, 1);
  assert.deepEqual(plan.sliceChecks, ["b"]);
  assert.equal(store.files.length, 3);
  assert.equal(store.files[1].md5, "changed");
});

test("作成日時が未保存のファイルは、中身が同じでも埋める", () => {
  const createdAt = new Date("2026-02-01T00:00:00Z");
  const entries = [{ driveFileId: "a", segments: ["箱.stl"], md5: "m", size: 1, createdAt, modifiedAt: createdAt }];
  const works = [{ id: 1, name: "箱", category: "", nameEdited: false, categoryEdited: false }];
  const file = {
    id: 1,
    workId: 1,
    driveFileId: "a",
    path: "箱.stl",
    type: "stl",
    version: null,
    md5: "m",
    size: 1,
    modifiedAt: createdAt,
    sliced: false,
    present: true,
  };
  const plan = planImport(works, [file], entries);
  assert.equal(plan.updates[0]?.data.driveCreatedAt, createdAt);
  assert.equal(plan.updates[0]?.contentChanged, false);
  assert.equal(planImport(works, [{ ...file, driveCreatedAt: createdAt }], entries).updates.length, 0);
});

test("ファイルが加わった作品と、消えたファイルが戻った作品を知らせる", () => {
  const at = new Date("2026-02-01T00:00:00Z");
  const entry = (driveFileId: string, name: string, md5: string) => ({
    driveFileId, segments: [name], md5, size: 1, modifiedAt: at,
  });
  const work = (id: number, name: string) => ({ id, name, category: "", nameEdited: false, categoryEdited: false });
  const file = (id: number, workId: number, path: string, present: boolean) => ({
    id, workId, driveFileId: `f${id}`, path, type: "stl", version: null, md5: `m${id}`, size: 1, modifiedAt: at,
    sliced: false, present,
  });
  const works = [work(1, "箱"), work(2, "棚"), work(3, "皿"), work(4, "蓋")];
  const files = [
    file(1, 1, "箱.stl", true),
    file(2, 2, "棚.stl", false),
    file(3, 3, "皿.stl", false),
    file(4, 4, "蓋.stl", true),
  ];
  const plan = planImport(works, files, [
    entry("f1", "箱.stl", "m1"),
    entry("new", "箱_v2.stl", "x"), // 版の追加
    entry("f2", "棚.stl", "m2"), // ゴミ箱から戻した
    entry("again", "皿.stl", "y"), // 同じ名前で入れ直した
    entry("f4", "蓋.stl", "changed"), // 上書きだけ
  ]);
  assert.deepEqual(plan.arrivedWorkIds.sort(), [1, 2, 3]);
});
