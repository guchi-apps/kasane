import { DriveError } from "../drive/client.ts";
import { ZipError } from "../drive/zip-entries.ts";
import { PrintInfoError, readPrintInfo, type PrintInfo } from "./print-info.ts";
import { fileReaderFor, resetFileReader } from "./source.ts";

/** 収集（collector）の MAX_3MF_BYTES と揃える。超えるファイルは収集が受け取らない */
export const MAX_PRINT_FILE_BYTES = 100 * 1024 * 1024;

type File = { driveFileId: string; type: string; md5: string | null };

/**
 * 印刷するファイルを読む。**ドライブの中身が取り込み時と同じことを確かめてから読む**
 * （指示に持たせる md5 と、画面で見せる内容を揃えるため）。
 */
export async function loadPrintInfo(file: File): Promise<PrintInfo & { md5: string; size: number }> {
  try {
    const { reader } = fileReaderFor(file);
    const current = await reader.stat(file.driveFileId);
    if (!file.md5 || current.md5 !== file.md5) {
      throw new PrintInfoError("ドライブの内容が取り込み時と違います。設定の「今すぐ取り込む」を実行してください");
    }
    if (current.size > MAX_PRINT_FILE_BYTES) {
      throw new PrintInfoError("ファイルが100MBを超えるため、画面からは印刷できません");
    }
    const info = await readPrintInfo(current.size, (start, end) => reader.read(file.driveFileId, start, end));
    return { ...info, md5: file.md5, size: current.size };
  } catch (error) {
    if (error instanceof PrintInfoError) throw error;
    console.error(`[print] ファイルの読み取りに失敗しました (${error instanceof Error ? error.name : "unknown"})`);
    // ゴミ箱・削除・壊れた中身は、待っても直らない
    if (error instanceof DriveError && error.status === 410) throw new PrintInfoError(error.message);
    if (error instanceof DriveError && error.status === 404) {
      throw new PrintInfoError("ドライブにファイルがありません。設定の「今すぐ取り込む」を実行してください");
    }
    if (error instanceof ZipError) {
      throw new PrintInfoError("ファイルの中身を読み取れません。スライスし直して保存してください");
    }
    resetFileReader();
    throw new PrintInfoError("ファイルを読み取れませんでした。少し待ってから開き直してください");
  }
}
