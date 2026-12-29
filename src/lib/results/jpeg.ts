/**
 * JPEGから付加情報を除く。位置情報（Exif・XMP）はAPPnの区間に入る。端末側の縮小でも消えるが、
 * それに頼らず保存の直前に必ず通す。画像として読めない並びなら null。
 */
export function stripJpegMetadata(data: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (data[0] !== 0xff || data[1] !== 0xd8) return null;
  const kept: [number, number][] = [[0, 2]];
  let at = 2;
  let scanned = false;
  while (at + 1 < data.length) {
    if (data[at] !== 0xff) return null;
    const marker = data[at + 1];
    if (marker === 0xff) {
      at += 1; // 区間の前の詰め物
      continue;
    }
    if (marker === 0xd9) {
      if (!scanned) return null;
      // 終わりの印より後ろは捨てる（別の画像が、その付加情報ごと続いていることがある）
      kept.push([at, at + 2]);
      return concat(data, kept);
    }
    if (at + 3 >= data.length) return null;
    const length = (data[at + 2] << 8) | data[at + 3];
    let end = at + 2 + length;
    if (length < 2 || end > data.length) return null;
    if (marker === 0xda) {
      scanned = true;
      // 画像の本体。次の印（FF00 と再開の印 D0–D7 を除く）まで進める
      while (end + 1 < data.length && !(data[end] === 0xff && !isScanByte(data[end + 1]))) end += 1;
    }
    // APP0（JFIF）と APP14（色の変換方法）は表示に要る。ほかの APPn とコメントは捨てる
    const metadata = marker === 0xfe || (marker >= 0xe1 && marker <= 0xef && marker !== 0xee);
    if (!metadata) kept.push([at, end]);
    at = end;
  }
  return null;
}

const isScanByte = (next: number) => next === 0x00 || (next >= 0xd0 && next <= 0xd7);

function concat(data: Uint8Array, ranges: [number, number][]): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(ranges.reduce((sum, [start, end]) => sum + end - start, 0));
  let offset = 0;
  for (const [start, end] of ranges) {
    result.set(data.subarray(start, end), offset);
    offset += end - start;
  }
  return result;
}
