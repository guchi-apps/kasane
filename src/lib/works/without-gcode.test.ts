import assert from "node:assert/strict";
import { test } from "node:test";
import { strToU8, unzipSync, zipSync } from "three/examples/jsm/libs/fflate.module.js";

import { withoutGcode } from "./without-gcode.ts";

const zip = (names: string[]) =>
  zipSync(Object.fromEntries(names.map((name) => [name, strToU8(name)]))).slice().buffer as ArrayBuffer;

test("gcodeが無ければ、作り直さずに元のデータを返す", () => {
  const data = zip(["3D/3dmodel.model", "Metadata/plate_1.gcode.md5"]);
  assert.equal(withoutGcode(data), data);
});

test("gcodeだけを落とす", () => {
  const data = zip(["3D/3dmodel.model", "3D/Objects/object_1.model", "Metadata/plate_1.gcode"]);
  const entries = unzipSync(new Uint8Array(withoutGcode(data)));
  assert.deepEqual(Object.keys(entries), ["3D/3dmodel.model", "3D/Objects/object_1.model"]);
});
