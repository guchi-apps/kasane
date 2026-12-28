import { prisma } from "../db.ts";
import { readDriveConfig } from "./client.ts";
import { runImport } from "./run-import.ts";

const INTERVAL_MS = 60 * 60 * 1000;
const FIRST_DELAY_MS = 30 * 1000;

export function startDriveImportSchedule() {
  if (!readDriveConfig()) return;
  const run = () => {
    runImport(prisma).catch(() => console.error("[drive-import] 結果を記録できませんでした"));
  };
  setTimeout(run, FIRST_DELAY_MS).unref();
  setInterval(run, INTERVAL_MS).unref();
}
