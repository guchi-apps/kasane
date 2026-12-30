/** 作品のファイルから、実際にプリンターへ送る中身を決める。 */
import { printerFileName } from "../printer/command.ts";
import { goneMessage, loadPrintInfo } from "../works/load-print-info.ts";
import { PrintInfoError } from "../works/print-info.ts";
import { fileReaderFor, resetFileReader } from "../works/source.ts";
import { isSliceable, slicePhase, sliceResultPath } from "./slice.ts";

type SliceRow = {
  status: string;
  claimedAt: Date | null;
  heartbeatAt: Date | null;
  sourceMd5: string;
  driveFileId: string | null;
  md5: string | null;
  support: boolean;
  copies: number;
  orient: boolean;
  layerHeight: number | null;
  bedTemp: number | null;
};

type File = {
  path: string;
  type: string;
  sliced: boolean | null;
  driveFileId: string;
  md5: string | null;
  slice: SliceRow | null;
};

/**
 * 印刷できる形なら、転送する名前と中身の持ち主を返す。印刷できないファイルは null。
 * `slice` があるのは、sekiso でスライスした結果を送るとき。
 */
export function printSource(file: File, now = new Date()) {
  const direct = printerFileName(file.path);
  if (direct && !isSliceable(file)) return { ...direct, slice: null };
  const { slice } = file;
  if (!isSliceable(file) || !slice?.driveFileId || !slice.md5) return null;
  if (slicePhase(slice, file.md5, now) !== "done") return null;
  const name = printerFileName(sliceResultPath(file.path));
  return name && { ...name, slice: { ...slice, driveFileId: slice.driveFileId, md5: slice.md5 } };
}

/** 元ファイルが、取り込みの後にドライブで変わっていないか。DBの md5 は1時間ごとにしか新しくならない */
async function assertSourceUnchanged(file: File, expected: string) {
  let current: { md5: string | null };
  try {
    current = await fileReaderFor(file).reader.stat(file.driveFileId);
  } catch (error) {
    console.error(`[print] 元ファイルの確認に失敗しました (${error instanceof Error ? error.name : "unknown"})`);
    const gone = goneMessage(error);
    if (gone) throw new PrintInfoError(gone);
    resetFileReader();
    throw new PrintInfoError("元のファイルを確かめられませんでした。少し待ってから開き直してください");
  }
  if (current.md5 !== expected) throw new PrintInfoError("元のファイルが変わりました。スライスし直してください");
}

/** 画面に出す内容。読めない・古いときは `PrintInfoError` */
export async function loadPrintTarget(file: File, source: NonNullable<ReturnType<typeof printSource>>) {
  if (!source.slice) return loadPrintInfo(file);
  await assertSourceUnchanged(file, source.slice.sourceMd5);
  return loadPrintInfo({ driveFileId: source.slice.driveFileId, type: "3mf", md5: source.slice.md5 });
}
