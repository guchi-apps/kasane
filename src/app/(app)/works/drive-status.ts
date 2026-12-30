import { prisma } from "@/lib/db";
import { readDriveConfig } from "@/lib/drive/client";
import { LAST_IMPORT_KEY, type ImportResult } from "@/lib/drive/run-import";
import { formatDateTime } from "../printer/format";
import type { DriveStatus } from "./drive-import-bar";

/** 呼ぶ側で認証を確かめてから使う。 */
export async function findDriveStatus(now: Date): Promise<DriveStatus> {
  const configured = readDriveConfig() !== null;
  const setting = await prisma.appSetting.findUnique({ where: { key: LAST_IMPORT_KEY } });
  const last: ImportResult | null = setting ? JSON.parse(setting.value) : null;
  const at = (value: string) => formatDateTime(new Date(value), now);

  if (!last) {
    return { configured, failed: false, at: null, detail: "1時間ごとに自動でも取り込みます" };
  }
  if (last.ok) {
    return { configured, failed: false, at: at(last.at), detail: `追加 ${last.added}・変更 ${last.changed}` };
  }
  const lastOk = last.lastOkAt ? ` ／ 最後に成功: ${at(last.lastOkAt)}` : "";
  return { configured, failed: true, at: at(last.at), detail: `${last.error}${lastOk}` };
}
