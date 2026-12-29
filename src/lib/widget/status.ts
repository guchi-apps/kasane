import { formatJst } from "../filament/calc.ts";
import { buildView, isActive, type PrinterRecord, type PrinterState } from "../printer/state.ts";

/**
 * ウィジェットへ返す内容。**項目を消したり意味を変えたりしない**（アプリの更新はWeb版より遅れるので、
 * 前の版の `ios/ProgressWidget/PrintStatus.swift` からも読まれる）。
 * 状態が分からないときと待機中は、古い印刷名や進捗を返さない。
 */
export type WidgetStatus = {
  /** この内容を確かめた時刻 */
  at: string;
  state: PrinterState;
  name: string | null;
  percent: number | null;
  layer: number | null;
  totalLayers: number | null;
  finishAt: string | null;
};

export function buildWidgetStatus(record: PrinterRecord | null, now: Date): WidgetStatus {
  const { printer, acknowledged } = buildView(record, now);
  const ended = printer?.state === "finished" || printer?.state === "failed";
  // 「取り出した」後は待機中として出す（ホームの状態カードと同じ）
  const state = !printer ? "unknown" : ended && acknowledged ? "idle" : printer.state;
  const job = isActive(state) || state === "finished" || state === "failed" ? printer?.job : undefined;
  return {
    at: formatJst(now),
    state,
    name: job?.name ?? null,
    percent: job?.progressPercent ?? null,
    layer: job?.layer ?? null,
    totalLayers: job?.totalLayers ?? null,
    // 止まっているあいだは、終了の目安が当てにならない
    finishAt: state === "paused" ? null : (job?.estimatedFinishAt ?? null),
  };
}
