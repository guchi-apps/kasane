// ZIP（3MF）の目次だけを部分取得して、中のファイル名を読む。全体はダウンロードしない。

import { inflateRawSync } from "node:zlib";

/** 先頭から start バイト目〜 end バイト目（両端を含む）を返す。 */
export type ReadRange = (start: number, end: number) => Promise<Buffer>;

const LOCAL_SIGNATURE = 0x04034b50;
const END_SIGNATURE = 0x06054b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_END_SIGNATURE = 0x06064b50;
const ENTRY_SIGNATURE = 0x02014b50;
/** 末尾レコード（22バイト）＋コメントの最大長＋ZIP64の位置レコード */
const TAIL_LENGTH = 22 + 0xffff + 20;
const MAX_DIRECTORY_LENGTH = 8 * 1024 * 1024;

/** ZIPとして読めない中身。読み直しても直らない */
export class ZipError extends Error {}

export type ZipEntry = { name: string; method: number; compressedSize: number; offset: number };

export async function listZipEntries(size: number, read: ReadRange): Promise<string[]> {
  return (await readZipDirectory(size, read)).map((entry) => entry.name);
}

export async function readZipDirectory(size: number, read: ReadRange): Promise<ZipEntry[]> {
  if (size < 22) throw new ZipError("not a zip file");
  const tailStart = Math.max(0, size - TAIL_LENGTH);
  const tail = await read(tailStart, size - 1);

  let end = tail.length - 22;
  while (end >= 0 && tail.readUInt32LE(end) !== END_SIGNATURE) end--;
  if (end < 0) throw new ZipError("zip end record not found");

  let length = tail.readUInt32LE(end + 12);
  let offset = tail.readUInt32LE(end + 16);
  if (length === 0xffffffff || offset === 0xffffffff) {
    const locator = end - 20;
    if (locator < 0 || tail.readUInt32LE(locator) !== ZIP64_LOCATOR_SIGNATURE) {
      throw new ZipError("zip64 locator not found");
    }
    const recordOffset = Number(tail.readBigUInt64LE(locator + 8));
    const record = await read(recordOffset, recordOffset + 55);
    if (record.readUInt32LE(0) !== ZIP64_END_SIGNATURE) throw new ZipError("zip64 end record not found");
    length = Number(record.readBigUInt64LE(40));
    offset = Number(record.readBigUInt64LE(48));
  }
  if (length > MAX_DIRECTORY_LENGTH || offset + length > size) throw new ZipError("invalid zip directory");
  if (length === 0) return [];

  const directory = await read(offset, offset + length - 1);
  const entries: ZipEntry[] = [];
  let position = 0;
  while (position + 46 <= directory.length && directory.readUInt32LE(position) === ENTRY_SIGNATURE) {
    const nameLength = directory.readUInt16LE(position + 28);
    const extraLength = directory.readUInt16LE(position + 30);
    const commentLength = directory.readUInt16LE(position + 32);
    entries.push({
      name: directory.toString("utf8", position + 46, position + 46 + nameLength),
      method: directory.readUInt16LE(position + 10),
      compressedSize: directory.readUInt32LE(position + 20),
      offset: directory.readUInt32LE(position + 42),
    });
    position += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** 1つのファイルだけを取り出す。大きすぎるもの・対応しない圧縮は失敗にする。 */
export async function readZipEntry(entry: ZipEntry, read: ReadRange, maxLength: number): Promise<Buffer> {
  if (entry.compressedSize > maxLength || (entry.method !== 0 && entry.method !== 8)) {
    throw new ZipError("unsupported zip entry");
  }
  const header = await read(entry.offset, entry.offset + 29);
  if (header.readUInt32LE(0) !== LOCAL_SIGNATURE) throw new ZipError("zip local header not found");
  const start = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  if (entry.compressedSize === 0) return Buffer.alloc(0);
  const data = await read(start, start + entry.compressedSize - 1);
  if (entry.method === 0) return data;
  try {
    return inflateRawSync(data, { maxOutputLength: maxLength });
  } catch {
    throw new ZipError("broken zip entry");
  }
}

/** スライス済みの3MFは、プレートごとのG-codeを持つ。 */
export function hasPlateGcode(names: string[]): boolean {
  return names.some((name) => /^\/?Metadata\/plate_\d+\.gcode$/i.test(name));
}
