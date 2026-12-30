import type { Print } from "@prisma/client";
import { formatGrams } from "@/lib/filament/format";
import { OutcomeTag } from "../prints/outcome-tag";
import { FilePicker, type FileGroup } from "./file-picker";
import { formatDateTime, formatDay } from "./format";
import { UNDATED_LABEL } from "@/lib/results/results";
import { IntentLink } from "../link-pending";

export const STATUS = {
  printing: ["印刷中", "bg-slate-900 text-white"],
  finished: ["完了", "bg-emerald-100 text-emerald-800"],
  stopped: ["停止", "bg-amber-100 text-amber-800"],
  unknown: ["結果不明", "bg-slate-300"],
} as const;

type PrintWithFile = Print & {
  file: { id: number; path: string; workId: number; work: { name: string } } | null;
};

/** `usageKeys` はいま在庫に残っている自動記録。無ければ、引いた記録は取り消されている */
export function PrintList({
  prints,
  usageKeys,
  files,
  now,
}: {
  prints: PrintWithFile[];
  usageKeys: Set<string>;
  files: FileGroup[];
  now: Date;
}) {
  return (
    <section className="rounded-card bg-white px-4 pt-4 pb-1">
      <h2 className="font-bold">最近の印刷</h2>
      {prints.length === 0 ? (
        <p className="mt-2 mb-3 text-sm text-slate-600">印刷の記録はまだありません。</p>
      ) : (
        <ul className="mt-1 divide-y divide-slate-100">
          {prints.map((print) => (
            <li key={print.id} className="py-3">
              <PrintSummary print={print} usageKeys={usageKeys} now={now} href={`/prints/${print.id}`} />
              <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs">
                {print.file && (
                  <IntentLink href={`/works/${print.file.workId}`} className="min-w-0 break-all underline">
                    {print.file.work.name} / {print.file.path.slice(print.file.path.lastIndexOf("/") + 1)}
                  </IntentLink>
                )}
                <FilePicker printId={print.id} fileId={print.fileId} jobName={print.jobName} files={files} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** 印刷1回の要約。`href` を渡すと、名前から記録画面を開ける */
export function PrintSummary({
  print,
  usageKeys,
  now,
  href,
}: {
  print: Print;
  usageKeys: Set<string>;
  now: Date;
  href?: string;
}) {
  const [label, tone] = STATUS[print.status as keyof typeof STATUS] ?? STATUS.unknown;
  return (
    <>
      <div className="flex items-center gap-2">
        <span className={`shrink-0 rounded-full px-3 py-0.5 text-xs font-bold ${tone}`}>{label}</span>
        <b className="min-w-0 flex-1 text-sm break-words">
          {href ? (
            <IntentLink href={href} className="underline decoration-slate-300 underline-offset-4 hover:decoration-slate-900">
              {print.jobName}
            </IntentLink>
          ) : (
            print.jobName
          )}
        </b>
        <OutcomeTag outcome={print.outcome} />
        <span className="shrink-0 text-sm font-bold tabular-nums">{amount(print, usageKeys)}</span>
      </div>
      <p className="mt-1 text-xs text-slate-600">{detail(print, now)}</p>
    </>
  );
}

function amount(print: Print, usageKeys: Set<string>) {
  if (print.usedG === null || print.usageKey === null) return null;
  if (!usageKeys.has(print.usageKey)) return <span className="text-xs font-normal">取り消し済み</span>;
  return (
    <>
      −{formatGrams(print.usedG)} g{print.estimated && <span className="ml-1 text-xs font-normal">概算</span>}
    </>
  );
}

function detail(print: Print, now: Date): string {
  if (print.manual) return `${print.undated ? UNDATED_LABEL : formatDay(print.startedAt)}・手で登録`;
  const start = formatDateTime(print.startedAt, now);
  if (print.status === "printing") return `${start} 開始`;
  if (print.status === "unknown") return `${start} 開始・終わりを確認できませんでした（使用量は引いていません）`;
  const parts = [print.endedAt ? `${start} – ${formatDateTime(print.endedAt, now)}` : start];
  if (print.status === "stopped" && print.progress !== null) parts[0] += `（${print.progress}%）`;
  parts.push(print.usedG !== null ? (print.spoolName ?? "") : "使用量は引いていません");
  return parts.filter(Boolean).join("・");
}
