import assert from "node:assert/strict";
import { test } from "node:test";
import { sample3mf } from "./dev-files.ts";
import { parseSliceInfo, PrintInfoError, readPrintInfo } from "./print-info.ts";

const plate = (model = "N1", filaments = '<filament id="1" type="PLA" used_g="3.24"/>') =>
  `<plate><metadata key="index" value="1"/><metadata key="printer_model_id" value="${model}"/><metadata key="prediction" value="572"/>${filaments}</plate>`;
const config = (...plates: string[]) => `<config>${plates.join("")}</config>`;

test("素材・使用量・予定時間を読む", () => {
  assert.deepEqual(parseSliceInfo(config(plate())), {
    plate: 1,
    filamentType: "PLA",
    material: "PLA",
    usedG: 3.2,
    minutes: 10,
  });
});

test("複数プレート・別の機種・複数色・素材不明は断る", () => {
  const two = '<filament id="1" type="PLA" used_g="1"/><filament id="2" type="PLA" used_g="1"/>';
  for (const xml of [
    config(plate(), plate()),
    config(plate("N2S")),
    config(plate("N1", two)),
    config(plate("N1", '<filament id="1" type="ASA" used_g="1"/>')),
    config(plate("N1", "")),
  ]) {
    assert.throws(() => parseSliceInfo(xml), PrintInfoError);
  }
});

test("ZIPから必要なところだけ読む", async () => {
  const data = sample3mf();
  const info = await readPrintInfo(data.length, async (start, end) => data.subarray(start, end + 1));
  assert.equal(info.filamentType, "PLA");
  assert.ok(info.image?.startsWith("data:image/png;base64,"));
});
