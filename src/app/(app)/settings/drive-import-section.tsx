import { prisma } from "@/lib/db";
import { readDriveConfig } from "@/lib/drive/client";
import { LAST_IMPORT_KEY, type ImportResult } from "@/lib/drive/run-import";
import { importFromDrive } from "./actions";
import { ImportButton } from "./import-button";

const dateTime = new Intl.DateTimeFormat("ja-JP", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Tokyo",
});

/** 呼ぶ側で認証を確かめてから使う。 */
export async function DriveImportSection() {
  const configured = readDriveConfig() !== null;
  const [setting, works, files, missing] = await Promise.all([
    prisma.appSetting.findUnique({ where: { key: LAST_IMPORT_KEY } }),
    prisma.work.count({ where: { files: { some: { present: true } } } }),
    prisma.workFile.count({ where: { present: true } }),
    prisma.workFile.count({ where: { present: false } }),
  ]);
  const last: ImportResult | null = setting ? JSON.parse(setting.value) : null;

  return (
    <section className="mt-6 rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="font-semibold">Googleドライブの取り込み</h2>
      <p className="mt-1 text-sm text-slate-600">
        {configured
          ? "1時間ごとに自動で取り込みます。ドライブは読み取るだけで、書き換えません。"
          : "Googleドライブの接続が設定されていません。"}
      </p>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        {[
          ["作品", works],
          ["ファイル", files],
          ["見つからない", missing],
        ].map(([label, count]) => (
          <div key={label} className="rounded-lg bg-slate-50 p-2">
            <dt className="text-xs text-slate-600">{label}</dt>
            <dd className="text-lg font-semibold">{count}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600" role="status">
          {last === null && "まだ取り込んでいません。"}
          {last?.ok &&
            `前回: ${dateTime.format(new Date(last.at))}（追加 ${last.added}・変更 ${last.changed}・新たに見つからない ${last.missing}）`}
          {last && !last.ok && (
            <span className="text-red-700">
              前回: {dateTime.format(new Date(last.at))} {last.error}
            </span>
          )}
        </p>
        <form action={importFromDrive}>
          <ImportButton disabled={!configured} />
        </form>
      </div>
    </section>
  );
}
