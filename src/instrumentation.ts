// サーバー起動時に一度だけ呼ばれる。Googleドライブの定期取り込みを始める。
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startDriveImportSchedule } = await import("./lib/drive/schedule");
    startDriveImportSchedule();
  }
}
