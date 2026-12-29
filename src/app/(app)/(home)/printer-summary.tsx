import { errorCodesOf } from "@/lib/printer/command";
import { groupByGuide } from "@/lib/printer/error-guide";
import { isActive, type PrinterView } from "@/lib/printer/state";
import { IntentLink } from "../link-pending";
import { formatAge, formatMinutes, formatTime } from "../printer/format";
import { AcknowledgeButton, Head, missingLabel, shownState, STATE_LABEL } from "../printer/status-card";

const HEADLINE = {
  idle: "待機しています",
  preparing: "印刷の準備中です",
  printing: "印刷しています",
  paused: "一時停止しています",
  finished: "印刷が終わりました",
  failed: "印刷が停止しました",
  unknown: "プリンターの状態が不明です",
} as const;

/** ホームの見出し。いまのプリンターを1文で言う */
export function headlineOf(view: PrinterView): string {
  if (!view.printer) return missingLabel(view)[1];
  if (errorCodesOf(view.printer).length > 0) return "エラーが出ています";
  return HEADLINE[shownState(view.printer, view.acknowledged).state];
}

/** プリンターの状態の短い版。温度・対処・停止はプリンターの画面にある */
export function PrinterSummary({ view }: { view: PrinterView }) {
  const { printer } = view;
  const age = view.ageSeconds === null ? null : `最終受信 ${formatAge(view.ageSeconds)}`;
  const link = (
    <p className="mt-2">
      <IntentLink href="/printer" className="inline-block py-1 text-sm font-bold text-orange-700">
        プリンターを開く ›
      </IntentLink>
    </p>
  );
  if (!printer) {
    const [tag, , note] = missingLabel(view);
    return (
      <section aria-label="プリンターの状態" className="rounded-card bg-white p-4">
        <Head tag={tag} tone="bg-slate-200" age={age} />
        <p className="mt-2 text-sm text-slate-600">{note}</p>
        {link}
      </section>
    );
  }

  const { job } = printer;
  const { state, tone } = shownState(printer, view.acknowledged);
  const errors = groupByGuide(errorCodesOf(printer));
  const percent = job.progressPercent;
  return (
    <section aria-label="プリンターの状態" className="rounded-card bg-white p-4">
      <Head tag={STATE_LABEL[state]} tone={tone} age={age} />
      {state !== "idle" && job.name && <p className="mt-2 text-lg font-bold break-words">{job.name}</p>}
      {errors.length > 0 && (
        <ul role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm font-bold text-red-800">
          {errors.map(({ guide, codes }) => (
            <li key={codes[0]}>{guide?.summary ?? codes.join("、")}</li>
          ))}
        </ul>
      )}
      {isActive(state) && (
        <>
          <div
            role="meter"
            aria-label="印刷の進捗"
            aria-valuenow={percent ?? 0}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-200"
          >
            <div className="h-full rounded-full bg-emerald-600" style={{ width: `${percent ?? 0}%` }} />
          </div>
          <p className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-sm tabular-nums">
            <b>{percent ?? "-"}%</b>
            {job.remainingMinutes !== null && (
              <span>
                残り <b>{formatMinutes(job.remainingMinutes)}</b>
                {job.estimatedFinishAt && `（${formatTime(new Date(job.estimatedFinishAt))}ごろ）`}
              </span>
            )}
          </p>
        </>
      )}
      {(state === "finished" || state === "failed") && <AcknowledgeButton />}
      {link}
    </section>
  );
}
