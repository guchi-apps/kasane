import assert from "node:assert/strict";
import { test } from "node:test";
import { matchFile } from "./match.ts";

const files = [
  { id: 1, path: "サンプル/箱_v1.stl" },
  { id: 2, path: "サンプル/箱_v2.3mf" },
  { id: 3, path: "フック.gcode.3mf" },
  { id: 4, path: "台.stl" },
  { id: 5, path: "台.3mf" },
  { id: 6, path: "Clip ver.2.stl" },
];

test("拡張子を除いた名前が1件だけ一致すれば結び付ける", () => {
  assert.equal(matchFile("箱_v2", files), 2);
  assert.equal(matchFile("箱_v2.3mf", files), 2);
  assert.equal(matchFile("フック.gcode.3mf", files), 3);
  assert.equal(matchFile("フック", files), 3);
  assert.equal(matchFile("clip VER.2", files), 6);
  // 濁点が分かれた表記（NFD）でも同じ名前とみなす
  assert.equal(matchFile("フック".normalize("NFD"), files), 3);
});

test("0件か2件以上なら決めない", () => {
  assert.equal(matchFile("箱", files), null);
  assert.equal(matchFile("台", files), null);
  assert.equal(matchFile("台.3mf", files), null);
  assert.equal(matchFile("無い名前", files), null);
});
