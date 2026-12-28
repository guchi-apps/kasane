import assert from "node:assert/strict";
import { test } from "node:test";
import { hasPlateGcode, listZipEntries } from "./zip-entries.ts";

/** 中身が空のファイルだけを持つZIPを組み立てる。 */
function buildZip(names: string[]): Buffer {
  const locals: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const name of names) {
    const bytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(bytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(bytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, bytes);
    directory.push(entry, bytes);
    offset += 30 + bytes.length;
  }
  const length = directory.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt32LE(length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...directory, end]);
}

const list = (zip: Buffer) =>
  listZipEntries(zip.length, async (start, end) => zip.subarray(start, end + 1));

test("目次からプレートのG-codeの有無を判定する", async () => {
  const sliced = await list(buildZip(["3D/3dmodel.model", "Metadata/plate_1.gcode"]));
  assert.equal(hasPlateGcode(sliced), true);
  const unsliced = await list(buildZip(["3D/3dmodel.model", "Metadata/plate_1.gcode.md5"]));
  assert.equal(hasPlateGcode(unsliced), false);
});

test("ZIPでないものは失敗にする", async () => {
  await assert.rejects(list(Buffer.alloc(100)));
});
