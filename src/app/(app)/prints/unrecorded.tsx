import type { Print } from "@prisma/client";
import { formatDateTime } from "../printer/format";
import { STATUS } from "../printer/print-list";
import { IntentLink } from "../link-pending";

/** 結果が未記入の印刷。`total` は一覧に出しきれないぶんも含めた件数 */
export function Unrecorded({ prints, total, now }: { prints: Print[]; total: number; now: Date }) {
  if (prints.length === 0) return null;
  return (
    <section className="rounded-lg border border-amber-300 bg-amber-50 p-4">
      <h2 className="font-bold">
        結果が未記入の印刷 <span className="text-xs font-normal text-slate-600">{total}件</span>
      </h2>
      <ul className="mt-1 divide-y divide-amber-200">
        {prints.map((print) => {
          const [label] = STATUS[print.status as keyof typeof STATUS] ?? STATUS.unknown;
          return (
            <li key={print.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <b className="text-sm break-words">{print.jobName}</b>
                <p className="text-xs text-slate-600">
                  {formatDateTime(print.endedAt ?? print.startedAt, now)}
                  {!print.endedAt && " 開始"}・{label}
                  {print.status === "stopped" && print.progress !== null && ` ${print.progress}%`}
                </p>
              </div>
              <IntentLink
                href={`/prints/${print.id}`}
                aria-label={`${print.jobName}の結果を記録する`}
                place="cover"
                className="relative flex h-11 shrink-0 items-center rounded-lg bg-slate-900 px-4 text-sm font-bold text-white"
              >
                記録する
              </IntentLink>
            </li>
          );
        })}
      </ul>
      {total > prints.length && <p className="mt-1 text-xs text-slate-600">新しい順に{prints.length}件を出しています。</p>}
    </section>
  );
}
