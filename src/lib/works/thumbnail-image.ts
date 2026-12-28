// 3MFの中のサムネイル画像だけを、部分取得で取り出す。
import { readZipDirectory, readZipEntry, type ReadRange } from "../drive/zip-entries.ts";

const MAX_IMAGE_LENGTH = 2 * 1024 * 1024;
/** 先にあるものを使う。スライサーのプレート画像、3MF標準のサムネイルの順 */
const CANDIDATES = [/^\/?Metadata\/plate_1\.png$/i, /^\/?Metadata\/thumbnail\.png$/i, /^\/?Thumbnails\/[^/]+\.png$/i];

/** 画像が無ければ null。 */
export async function extract3mfImage(size: number, read: ReadRange): Promise<Buffer | null> {
  const entries = await readZipDirectory(size, read);
  for (const pattern of CANDIDATES) {
    const entry = entries.find((item) => pattern.test(item.name));
    if (entry) return readZipEntry(entry, read, MAX_IMAGE_LENGTH);
  }
  return null;
}
