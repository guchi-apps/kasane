// ZIP（3MF）の目次だけを部分取得して、中のファイル名を読む。全体はダウンロードしない。

/** 先頭から start バイト目〜 end バイト目（両端を含む）を返す。 */
export type ReadRange = (start: number, end: number) => Promise<Buffer>;

const END_SIGNATURE = 0x06054b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_END_SIGNATURE = 0x06064b50;
const ENTRY_SIGNATURE = 0x02014b50;
/** 末尾レコード（22バイト）＋コメントの最大長＋ZIP64の位置レコード */
const TAIL_LENGTH = 22 + 0xffff + 20;
const MAX_DIRECTORY_LENGTH = 8 * 1024 * 1024;

export async function listZipEntries(size: number, read: ReadRange): Promise<string[]> {
  if (size < 22) throw new Error("not a zip file");
  const tailStart = Math.max(0, size - TAIL_LENGTH);
  const tail = await read(tailStart, size - 1);

  let end = tail.length - 22;
  while (end >= 0 && tail.readUInt32LE(end) !== END_SIGNATURE) end--;
  if (end < 0) throw new Error("zip end record not found");

  let length = tail.readUInt32LE(end + 12);
  let offset = tail.readUInt32LE(end + 16);
  if (length === 0xffffffff || offset === 0xffffffff) {
    const locator = end - 20;
    if (locator < 0 || tail.readUInt32LE(locator) !== ZIP64_LOCATOR_SIGNATURE) {
      throw new Error("zip64 locator not found");
    }
    const recordOffset = Number(tail.readBigUInt64LE(locator + 8));
    const record = await read(recordOffset, recordOffset + 55);
    if (record.readUInt32LE(0) !== ZIP64_END_SIGNATURE) throw new Error("zip64 end record not found");
    length = Number(record.readBigUInt64LE(40));
    offset = Number(record.readBigUInt64LE(48));
  }
  if (length > MAX_DIRECTORY_LENGTH || offset + length > size) throw new Error("invalid zip directory");
  if (length === 0) return [];

  const directory = await read(offset, offset + length - 1);
  const names: string[] = [];
  let position = 0;
  while (position + 46 <= directory.length && directory.readUInt32LE(position) === ENTRY_SIGNATURE) {
    const nameLength = directory.readUInt16LE(position + 28);
    const extraLength = directory.readUInt16LE(position + 30);
    const commentLength = directory.readUInt16LE(position + 32);
    names.push(directory.toString("utf8", position + 46, position + 46 + nameLength));
    position += 46 + nameLength + extraLength + commentLength;
  }
  return names;
}

/** スライス済みの3MFは、プレートごとのG-codeを持つ。 */
export function hasPlateGcode(names: string[]): boolean {
  return names.some((name) => /^\/?Metadata\/plate_\d+\.gcode$/i.test(name));
}
