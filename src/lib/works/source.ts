// 作品のファイルを読む口。本番はドライブ、開発用の架空データ（seed-）は手元で作った中身を返す。
import { createHash } from "node:crypto";
import { createDriveSource, DriveError, readDriveConfig, type DriveSource } from "../drive/client.ts";
import { sample3mf, sampleStl } from "./dev-files.ts";

export type FileReader = Pick<DriveSource, "read" | "stat" | "download">;

/** アクセストークンは1時間で切れるので、その前に作り直す */
const TOKEN_LIFETIME_MS = 50 * 60_000;
let cached: { source: DriveSource; createdAt: number } | undefined;

function devReader(data: Buffer): FileReader {
  return {
    read: async (_id, start, end) => data.subarray(start, end + 1),
    stat: async () => ({ md5: createHash("md5").update(data).digest("hex"), size: data.length }),
    download: async () => new Response(new Uint8Array(data)),
  };
}

export function fileReaderFor(file: { driveFileId: string; type: string }): { reader: FileReader; size?: number } {
  if (process.env.NODE_ENV !== "production" && file.driveFileId.startsWith("seed-")) {
    const data = file.type === "3mf" ? sample3mf() : sampleStl();
    return { reader: devReader(data), size: data.length };
  }
  if (!cached || Date.now() - cached.createdAt > TOKEN_LIFETIME_MS) {
    const config = readDriveConfig();
    if (!config) throw new DriveError("Googleドライブの接続が設定されていません");
    cached = { source: createDriveSource(config), createdAt: Date.now() };
  }
  return { reader: cached.source };
}

/** 失敗したトークンの取得を持ち続けないように、次の回で作り直す */
export function resetFileReader() {
  cached = undefined;
}
