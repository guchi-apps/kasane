/** 印刷の記録（`prints`）をどう変えるかを決める。DBには触らない。 */
import { isActive, type Snapshot } from "./state.ts";

export type PrintStatus = "printing" | "finished" | "stopped" | "unknown";

/** 終わっていない記録 */
export type OpenPrint = { jobName: string; progress: number | null };

export type PrintPlan = {
  /** 終わっていない記録の扱い。null は触らない */
  open: { status: PrintStatus; progress?: number; ended: boolean } | null;
  /** 新しく始まった印刷 */
  create: { jobName: string; progress: number | null } | null;
};

/**
 * 収集が送るキーに頼らず、「終わっていない記録＋ジョブ名」で同じ印刷かを見る
 * （3MFを読めない印刷にはキーが無く、収集を再起動すると変わるため）。
 *
 * `before` が null（収集が止まっていた後など）のときに終わっていた印刷は、「結果不明」にする。
 */
export function planPrint(open: OpenPrint | null, before: Snapshot | null, current: Snapshot): PrintPlan {
  const { name } = current.job;
  // 準備中の進捗は前の印刷の値が残っていることがあるので使わない
  const progress = current.state === "preparing" ? null : current.job.progressPercent;
  const unknown = { status: "unknown" as const, ended: false };

  if (isActive(current.state)) {
    if (!name) return { open: null, create: null };
    // 進捗が戻っていたら、同じ名前でも刷り直し
    const same = open && open.jobName === name && !(progress !== null && open.progress !== null && progress < open.progress);
    if (same) {
      return { open: { status: "printing", progress: progress ?? undefined, ended: false }, create: null };
    }
    return { open: open ? unknown : null, create: { jobName: name, progress } };
  }
  if (!open || current.state === "unknown") return { open: null, create: null };

  const ended = current.state === "finished" || current.state === "failed";
  if (ended && (name === null || name === open.jobName) && before && isActive(before.state)) {
    return {
      open: {
        status: current.state === "finished" ? "finished" : "stopped",
        progress: current.state === "finished" ? 100 : (progress ?? undefined),
        ended: true,
      },
      create: null,
    };
  }
  return { open: unknown, create: null };
}
