import assert from "node:assert/strict";
import { test } from "node:test";
import { browseFolder, foldersOf } from "./folders.ts";

const file = (path: string, present = true) => ({ path, present });

test("分類より下の階層を返し、直下は空文字にする", () => {
  assert.deepEqual(foldersOf("工作", [file("工作/箱/ふた/a.stl"), file("工作/b.stl")]), ["箱/ふた", ""]);
  assert.deepEqual(foldersOf("", [file("a.stl")]), [""]);
});

test("消えたファイルの場所は、現存するファイルがあれば使わない", () => {
  assert.deepEqual(foldersOf("工作", [file("工作/旧/a.stl", false), file("工作/箱/a.stl")]), ["箱"]);
  assert.deepEqual(foldersOf("工作", [file("工作/旧/a.stl", false)]), ["旧"]);
});

test("画面で直した分類がドライブの場所と違えば、直下に置く", () => {
  assert.deepEqual(foldersOf("別の分類", [file("工作/箱/a.stl")]), [""]);
});

const works = [
  { id: 1, folders: [""] },
  { id: 2, folders: ["箱"] },
  { id: 3, folders: ["箱/ふた", "箱/底"] },
  { id: 4, folders: ["箱2"] },
];
const ids = (result: { works: { id: number }[] }) => result.works.map((work) => work.id);

test("1つ下のフォルダと、直接ある作品を分ける", () => {
  const top = browseFolder(works, "", false);
  assert.deepEqual(top.folders, [
    { name: "箱", path: "箱", count: 2 },
    { name: "箱2", path: "箱2", count: 1 },
  ]);
  assert.deepEqual(ids(top), [1]);
  const box = browseFolder(works, "箱", false);
  assert.deepEqual(box.folders.map((folder) => folder.path), ["箱/ふた", "箱/底"]);
  assert.deepEqual(ids(box), [2]);
});

test("絞り込み中は、開いている場所より下をまとめて返す", () => {
  assert.deepEqual(ids(browseFolder(works, "箱", true)), [2, 3]);
  assert.deepEqual(browseFolder(works, "箱", true).folders, []);
  assert.deepEqual(ids(browseFolder(works, "", true)), [1, 2, 3, 4]);
});
