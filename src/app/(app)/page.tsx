import { getCurrentUser } from "@/lib/auth";
import { buildViews } from "@/lib/filament/calc";
import { filamentStore } from "@/lib/filament/server";
import { printerStore } from "@/lib/printer/server";
import { buildView } from "@/lib/printer/state";
import { AutoRefresh } from "./printer/auto-refresh";
import { PrintList } from "./printer/print-list";
import { StatusCard } from "./printer/status-card";

export default async function HomePage() {
  // 表示の出し分けはレイアウトが受け持つ。ここではデータを読ませないことだけを担う。
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  const [record, prints, document] = await Promise.all([
    printerStore.read(),
    printerStore.recentPrints(),
    filamentStore.read(),
  ]);
  const now = new Date();
  const spool = buildViews(document).find((item) => item.active);
  const usageKeys = new Set(document.spools.flatMap((item) => item.usages.flatMap((usage) => usage.jobKey ?? [])));

  return (
    <>
      <AutoRefresh seconds={15} />
      <h1 className="sr-only">ホーム</h1>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <StatusCard view={buildView(record, now)} spool={spool} />
        <PrintList prints={prints} usageKeys={usageKeys} now={now} />
      </div>
      {/* 作品一覧（#4）ができるまでの仮の欄 */}
      <h2 className="mt-6 font-bold">作品</h2>
      <p className="mt-2 text-sm text-slate-600">作品の一覧は準備中です。</p>
    </>
  );
}
