import type { Metadata } from "next";
import packageJson from "../../../../package.json";
import { getCurrentUser } from "@/lib/auth";
import { APP_CHANGELOG } from "@/lib/changelog";
import { DriveImportSection } from "./drive-import-section";

export const metadata: Metadata = { title: "設定 | sekiso" };

export default async function SettingsPage() {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-xl font-bold">設定</h1>

      <section className="mt-6 rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="font-semibold">アカウント</h2>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm break-all">
            {current.email}
          </p>
          <form action="/auth/signout" method="post">
            <button
              type="submit"
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50"
            >
              ログアウト
            </button>
          </form>
        </div>
      </section>

      <DriveImportSection />

      <section className="mt-6 rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="font-semibold">更新履歴</h2>
        <p className="mt-1 text-sm text-slate-600">現在のバージョン: {packageJson.version}</p>
        {APP_CHANGELOG.length === 0 && (
          <p className="mt-3 text-sm text-slate-600">更新履歴はまだありません。</p>
        )}
        {APP_CHANGELOG.map((entry) => (
          <article key={entry.version} className="mt-4 border-t border-slate-200 pt-4 text-sm">
            <h3 className="font-semibold">
              {entry.version}
              <time dateTime={entry.date} className="ml-2 font-normal text-slate-600">
                {entry.date}
              </time>
            </h3>
            <ul className="mt-2 list-disc pl-5">
              {entry.changes.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
            {entry.usage && (
              <div className="mt-2 text-slate-600">
                {entry.usage.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
            )}
          </article>
        ))}
      </section>
    </div>
  );
}
