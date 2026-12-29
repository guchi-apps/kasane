import type { Print, PrintFit } from "@prisma/client";
import { formatGrams } from "@/lib/filament/format";
import { formatMm, UNDATED_LABEL } from "@/lib/results/results";
import { VerdictTag } from "../../fits/verdict-tag";
import { formatDay } from "../../printer/format";
import { STATUS } from "../../printer/print-list";
import { OutcomeTag } from "../../prints/outcome-tag";
import { IntentLink } from "../../link-pending";

type HistoryPrint = Print & {
  file: { path: string; version: string | null } | null;
  fits: PrintFit[];
  photos: { id: number }[];
};

/** この作品のファイルに結び付いた印刷。どの版を、どのフィラメントで刷って、どうだったか */
export function PrintHistory({ prints, usageKeys }: { prints: HistoryPrint[]; usageKeys: Set<string> }) {
  return (
    <section className="mt-4 rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="font-bold">
        印刷の履歴 {prints.length > 0 && <span className="text-xs font-normal text-slate-600">{prints.length}回</span>}
      </h2>
      {prints.length === 0 && (
        <p className="mt-1 text-sm text-slate-600">
          この作品に結び付いた印刷はまだありません。「印刷を登録」するか、ホームの「最近の印刷」でファイルを選ぶと、ここに出ます。
        </p>
      )}
      <ul className="mt-1 divide-y divide-slate-100">
        {prints.map((print) => {
          const [status, tone] = STATUS[print.status as keyof typeof STATUS] ?? STATUS.unknown;
          // 取り消された差し引きの量は出さない
          const used = print.usedG !== null && print.usageKey !== null && usageKeys.has(print.usageKey);
          return (
            <li key={print.id}>
              <IntentLink href={`/prints/${print.id}`} place="cover" className="relative flex items-start gap-3 py-3 hover:bg-slate-50">
                {print.photos[0] && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/photos/${print.photos[0].id}`}
                    alt=""
                    loading="lazy"
                    className="size-14 shrink-0 rounded-md object-cover"
                  />
                )}
                <div className="min-w-0 flex-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="break-all">{print.file?.version ?? print.file?.path.split("/").at(-1)}</b>
                    {print.status !== "finished" && (
                      <span className={`rounded-full px-3 py-0.5 text-xs font-bold ${tone}`}>{status}</span>
                    )}
                    <OutcomeTag outcome={print.outcome} />
                    <span className="text-xs text-slate-600">{print.undated ? UNDATED_LABEL : formatDay(print.endedAt ?? print.startedAt)}</span>
                    {print.manual && (
                      <span className="rounded-full bg-slate-200 px-3 py-0.5 text-xs font-bold text-slate-700">手で登録</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">
                    {[
                      // 手で登録した記録は、フィラメントを持たない
                      print.manual ? null : (print.spoolName ?? "フィラメント不明"),
                      used && `${formatGrams(print.usedG!)} g${print.estimated ? "（概算）" : ""}`,
                    ]
                      .filter(Boolean)
                      .join("・")}
                  </p>
                  {print.resultMemo && <p className="mt-1 break-words whitespace-pre-wrap">{print.resultMemo}</p>}
                  {print.fits.length > 0 && (
                    <ul className="mt-1 space-y-1">
                      {print.fits.map((fit) => (
                        <li key={fit.id} className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="break-words tabular-nums">
                            {fit.partner} {formatMm(fit.clearanceMm)} mm
                          </span>
                          <VerdictTag verdict={fit.verdict} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <span aria-hidden className="text-slate-400">
                  ›
                </span>
              </IntentLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
