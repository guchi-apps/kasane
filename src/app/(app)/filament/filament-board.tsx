"use client";

import { useState, useTransition } from "react";
import type { SpoolView } from "@/lib/filament/calc";
import { calcRows, formatDate, formatGrams, historyRows, levelHint } from "@/lib/filament/format";
import * as actions from "./actions";
import { SpoolForm, UsageForm, WeighForm } from "./spool-forms";
import { DANGER, PRIMARY, SECONDARY } from "./ui";

/** 操作を実行する。成功したら `onDone` を呼ぶ */
type Run = (action: () => Promise<actions.ActionResult>, onDone?: () => void) => void;

/** 画面に最初から出す履歴の件数 */
const HISTORY_LIMIT = 8;

export function FilamentBoard({ spools, today }: { spools: SpoolView[]; today: string }) {
  const inUse = spools.filter((spool) => !spool.archived);
  const archived = spools.filter((spool) => spool.archived);
  const active = spools.find((spool) => spool.active);

  const [expandedId, setExpandedId] = useState<string | null>(() => active?.id ?? inUse[0]?.id ?? null);
  const [adding, setAdding] = useState(false);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  const run: Run = (action, onDone) => {
    setError(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.error === null) onDone?.();
        else setError(result.error);
      } catch {
        setError("通信できませんでした。画面を読み込み直して、記録されたか確かめてください");
      }
    });
  };

  const renderCard = (spool: SpoolView) => (
    <SpoolCard
      key={spool.id}
      spool={spool}
      today={today}
      busy={busy}
      run={run}
      expanded={expandedId === spool.id}
      onToggle={() => setExpandedId(expandedId === spool.id ? null : spool.id)}
    />
  );

  return (
    <div className="mt-2 flex flex-col gap-3">
      <p className="text-sm text-slate-600">{active ? `使用中: ${active.name}` : "使用中のスプールはありません"}</p>

      {/* どのスプールを操作していても見えるように、画面の下へ固定する */}
      {error && (
        <p
          role="alert"
          className="fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] max-sm:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 mx-auto max-w-3xl rounded-lg bg-red-700 px-4 py-3 text-sm text-white"
        >
          {error}
          <button type="button" className="ml-3 underline" onClick={() => setError(null)}>
            閉じる
          </button>
        </p>
      )}

      {spools.length === 0 && !adding && <p className="text-sm">まだスプールが登録されていません。</p>}

      {inUse.map(renderCard)}

      {adding ? (
        <SpoolForm
          spool={null}
          busy={busy}
          onCancel={() => setAdding(false)}
          onSubmit={(fields) => run(() => actions.addSpool(fields), () => setAdding(false))}
        />
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="rounded-lg border-2 border-dashed border-slate-300 py-3 text-sm font-bold text-slate-600"
        >
          ＋ スプールを追加
        </button>
      )}

      {archived.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={archivedOpen}
            onClick={() => setArchivedOpen(!archivedOpen)}
            className="py-2 text-sm text-slate-600"
          >
            使い切ったスプール {archived.length}本 {archivedOpen ? "▲" : "▼"}
          </button>
          {archivedOpen && archived.map(renderCard)}
        </>
      )}
    </div>
  );
}

function SpoolCard({
  spool,
  today,
  busy,
  run,
  expanded,
  onToggle,
}: {
  spool: SpoolView;
  today: string;
  busy: boolean;
  run: Run;
  expanded: boolean;
  onToggle: () => void;
}) {
  const hint = levelHint(spool.level);
  const warn = spool.level === "ok" ? "" : "text-amber-700";

  return (
    <section className={`rounded-lg border bg-white p-3 ${spool.active ? "border-slate-900 border-2" : "border-slate-200"}`}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-3 py-1 text-left"
        >
          <span
            aria-hidden
            className="size-8 shrink-0 rounded-full border border-slate-300"
            style={{ background: spool.color ?? "transparent" }}
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-bold">{spool.name}</span>
            <span className="block truncate text-xs text-slate-600">
              {spool.active && <b className="mr-2 text-slate-900">使用中</b>}
              {spool.material}
              {spool.purchasedOn && `・${formatDate(spool.purchasedOn, today)} 購入`}
            </span>
          </span>
          <span className="shrink-0 text-right text-xs text-slate-600 tabular-nums">
            <b className={`text-lg ${warn || "text-slate-900"}`}>{formatGrams(spool.remainingG)} g</b>
            <br />
            {spool.percent}%{hint && <span className={`ml-1 ${warn}`}>{hint}</span>}
          </span>
        </button>
      </div>
      <div
        role="meter"
        aria-label={`${spool.name}の残量`}
        aria-valuenow={spool.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"
      >
        <div
          className={`h-full ${spool.level === "ok" ? "bg-emerald-600" : "bg-amber-600"}`}
          style={{ width: `${spool.percent}%` }}
        />
      </div>
      {!spool.active && !spool.archived && (
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => actions.setActiveSpool(spool.id))}
            className="rounded-full border border-slate-300 px-4 py-2 text-xs font-bold disabled:opacity-50"
          >
            これを使う
          </button>
        </div>
      )}
      {expanded && <SpoolDetail spool={spool} today={today} busy={busy} run={run} />}
    </section>
  );
}

function SpoolDetail({ spool, today, busy, run }: { spool: SpoolView; today: string; busy: boolean; run: Run }) {
  const [mode, setMode] = useState<"usage" | "weigh" | "edit" | null>(null);
  // 取り消しと削除は残量が動くので、同じ場所でもう一度押させる
  const [pending, setPending] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const close = () => setMode(null);
  const toggle = (next: "usage" | "weigh" | "edit") => setMode(mode === next ? null : next);
  const history = historyRows(spool);

  return (
    <div className="mt-3 border-t border-slate-200 pt-3">
      <dl className="text-sm tabular-nums">
        {calcRows(spool, today).map((row) => (
          <div
            key={row.label}
            className={`flex justify-between gap-3 py-0.5 ${row.total ? "mt-1 border-t border-slate-200 pt-2 font-bold" : "text-slate-600"}`}
          >
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>

      {spool.memo && mode !== "edit" && (
        <p className="mt-3 text-sm break-words whitespace-pre-wrap">{spool.memo}</p>
      )}

      {!spool.archived && (
        <div className="mt-3 flex gap-2">
          <button type="button" className={mode === "usage" ? SECONDARY : PRIMARY} onClick={() => toggle("usage")}>
            使用量を記録
          </button>
          <button type="button" className={SECONDARY} onClick={() => toggle("weigh")}>
            計量して合わせる
          </button>
        </div>
      )}

      {mode === "usage" && (
        <UsageForm
          today={today}
          busy={busy}
          onCancel={close}
          onSubmit={(grams, date, note) => run(() => actions.recordUsage(spool.id, grams, date, note), close)}
        />
      )}
      {mode === "weigh" && (
        <WeighForm
          spool={spool}
          today={today}
          busy={busy}
          onCancel={close}
          onEditSpool={() => setMode("edit")}
          onSubmit={(gross, date) => run(() => actions.recordWeighing(spool.id, gross, date), close)}
        />
      )}
      {mode === "edit" && (
        <SpoolForm
          spool={spool}
          busy={busy}
          onCancel={close}
          onSubmit={(fields) => run(() => actions.updateSpool(spool.id, fields), close)}
        />
      )}

      {history.length > 0 && (
        <div className="mt-4">
          <h3 className="text-xs text-slate-600">履歴</h3>
          <ul className="divide-y divide-slate-100 text-sm tabular-nums">
            {(showAll ? history : history.slice(0, HISTORY_LIMIT)).map((row) => (
              <li key={row.key} className="flex items-center gap-2 py-1">
                <span className="shrink-0 text-slate-600">{formatDate(row.date, today)}</span>
                <span className={`min-w-0 flex-1 break-words ${row.settled ? "text-slate-500" : ""}`}>
                  {row.label}
                  {row.badge && <span className="ml-1 text-xs text-slate-600">［{row.badge}］</span>}
                  {row.settled && <span className="ml-1 text-xs">計量に反映済み</span>}
                </span>
                <span className={`shrink-0 ${row.settled ? "text-slate-500" : "font-bold"}`}>{row.value}</span>
                {pending === row.key ? (
                  <button
                    type="button"
                    disabled={busy}
                    className={`shrink-0 ${DANGER}`}
                    onClick={() => {
                      setPending(null);
                      run(() =>
                        row.kind === "usage"
                          ? actions.removeUsage(spool.id, row.id)
                          : actions.removeWeighing(spool.id, row.id),
                      );
                    }}
                  >
                    確定
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    className="shrink-0 px-2 py-2 text-xs text-slate-600 underline disabled:opacity-50"
                    aria-label={`${formatDate(row.date, today)}の${row.kind === "usage" ? "使用量" : "計量"}を取り消す`}
                    onClick={() => setPending(row.key)}
                  >
                    取り消す
                  </button>
                )}
              </li>
            ))}
          </ul>
          {history.length > HISTORY_LIMIT && (
            <button type="button" className="py-2 text-xs underline" onClick={() => setShowAll(!showAll)}>
              {showAll ? "閉じる" : `すべて表示（${history.length}件）`}
            </button>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 text-xs text-slate-600">
        <button type="button" className="py-2 underline" onClick={() => toggle("edit")}>
          スプールの設定
        </button>
        <button
          type="button"
          disabled={busy}
          className="py-2 underline disabled:opacity-50"
          onClick={() => run(() => actions.updateSpool(spool.id, { archived: !spool.archived }))}
        >
          {spool.archived ? "使い切りを戻す" : "使い切りにする"}
        </button>
        {spool.active && (
          <button
            type="button"
            disabled={busy}
            className="py-2 underline disabled:opacity-50"
            onClick={() => run(() => actions.setActiveSpool(null))}
          >
            使用中を外す
          </button>
        )}
        {pending === "spool" ? (
          <button type="button" disabled={busy} className={DANGER} onClick={() => run(() => actions.deleteSpool(spool.id))}>
            記録ごと削除する
          </button>
        ) : (
          <button type="button" className="py-2 underline" onClick={() => setPending("spool")}>
            削除
          </button>
        )}
      </div>
    </div>
  );
}
