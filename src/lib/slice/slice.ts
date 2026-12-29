/**
 * 画面から頼むスライスの決まり。DBには触らない。
 *
 * スライスは subpc の常駐プログラム（`slicer/`）が取りに来て実行し、結果をドライブへ置く。
 * ここの対応素材と個数の上限は、`slicer/slicing.py` の `FILAMENTS` と揃える。
 */

export const SLICEABLE_TYPES: readonly string[] = ["stl", "step", "3mf"];
export const SLICE_MATERIALS: readonly string[] = ["PLA", "PETG", "TPU"];
export const MAX_COPIES = 20;
/** 受け取ったあと、この時間を過ぎても報告が無ければ失敗とみなす（変換・スライス・送信の上限の合計より長く） */
export const LOST_MS = 30 * 60_000;
/** 処理中の応答がこの時間途切れたら、途中で止まったとみなす（subpcは20秒ごとに応答する） */
export const HEARTBEAT_LOST_MS = 2 * 60_000;
/** この時間より長く受け取られないままで、subpcの呼び出しも無ければ知らせる */
export const SLICER_QUIET_MS = 60_000;

/** スライスできる元ファイル。スライス済みの3MFは、そのまま印刷できるので対象外 */
export const isSliceable = (file: { type: string; sliced: boolean | null }) =>
  SLICEABLE_TYPES.includes(file.type) && (file.type !== "3mf" || file.sliced === false);

/** 結果のファイル名。元ファイルの拡張子を `.gcode.3mf` に置き換える */
export function sliceResultPath(path: string): string {
  return `${path.slice(path.lastIndexOf("/") + 1).replace(/(\.gcode)?\.[^.]*$/i, "")}.gcode.3mf`;
}

/** subpcが知らせる処理の段階。`slicer/sekiso_slicer.py` と揃える */
export const SLICE_STAGES = ["fetching", "slicing", "saving"] as const;
export type SliceStage = (typeof SLICE_STAGES)[number];

export const asSliceStage = (value: unknown): SliceStage | null =>
  SLICE_STAGES.find((stage) => stage === value) ?? null;

export type SlicePhase = "waiting" | "slicing" | "done" | "stale" | "failed" | "lost";

export function slicePhase(
  slice: { status: string; claimedAt: Date | null; heartbeatAt: Date | null; sourceMd5: string },
  sourceMd5: string | null,
  now: Date,
): SlicePhase {
  if (slice.status === "pending") return "waiting";
  if (slice.status === "running") {
    // 応答はスライサー全体ではなく依頼ごとに見る（再起動したスライサーは、残された依頼を続けないため）
    const silent = slice.heartbeatAt !== null && now.getTime() - slice.heartbeatAt.getTime() > HEARTBEAT_LOST_MS;
    return silent || now.getTime() - (slice.claimedAt?.getTime() ?? 0) > LOST_MS ? "lost" : "slicing";
  }
  if (slice.status === "done") return slice.sourceMd5 === sourceMd5 ? "done" : "stale";
  return "failed";
}

export type StepState = "done" | "current" | "failed" | "todo";

/**
 * 画面に出す4段階（受け付け・取得・スライス・保存）の状態。どこで失敗したか分からない依頼は null。
 */
export function sliceSteps(phase: SlicePhase, stage: SliceStage | null): StepState[] | null {
  if (phase === "stale") return null;
  if (phase === "waiting") return ["done", "todo", "todo", "todo"];
  if (phase === "done") return ["done", "done", "done", "done"];
  if (phase === "failed" && stage === null) return null;
  const at = stage === null ? 1 : SLICE_STAGES.indexOf(stage) + 1;
  const here = phase === "slicing" ? "current" : "failed";
  return [0, 1, 2, 3].map((index) => (index < at ? "done" : index === at ? here : "todo"));
}

export type SlicerState = "running" | "unready" | "stopped";

/** subpcのスライサーの状態。`busy` は、応答が続いている依頼があるか */
export function slicerState(
  slicer: { seenAt: number | null; driveReady: boolean | null; busy: boolean },
  now: Date,
): SlicerState {
  const quiet = slicer.seenAt === null || now.getTime() - slicer.seenAt > SLICER_QUIET_MS;
  if (quiet && !slicer.busy) return "stopped";
  return slicer.driveReady === false ? "unready" : "running";
}

export type SliceOptions = { support: boolean; copies: number; orient: boolean };

export function parseSliceOptions(form: FormData): SliceOptions | string {
  const copies = Number(form.get("copies"));
  if (!Number.isSafeInteger(copies) || copies < 1 || copies > MAX_COPIES) {
    return `個数は1〜${MAX_COPIES}で指定してください`;
  }
  return { support: form.get("support") === "on", copies, orient: form.get("orient") === "on" };
}

export type SliceReport =
  | { attempt: number; ok: false; message: string; driveFileId?: string; stage?: SliceStage }
  | {
      attempt: number;
      ok: true;
      driveFileId: string;
      md5: string;
      bedTemp: number;
      layerHeight: number;
      usedG: number;
      minutes: number | null;
    };

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const isDriveFileId = (value: unknown): value is string => typeof value === "string" && /^[\w-]{1,128}$/.test(value);

export function parseSliceReport(body: unknown): SliceReport | null {
  const report = body as Record<string, unknown> | null;
  if (!report || !Number.isSafeInteger(report.attempt)) return null;
  const attempt = report.attempt as number;
  if (report.ok === false) {
    const message = typeof report.message === "string" && report.message ? report.message : "スライスに失敗しました";
    const stage = asSliceStage(report.stage);
    const failed = { attempt, ok: false as const, message: message.slice(0, 200), ...(stage && { stage }) };
    return isDriveFileId(report.driveFileId) ? { ...failed, driveFileId: report.driveFileId } : failed;
  }
  const info = report.info as Record<string, unknown> | undefined;
  const { driveFileId, md5 } = report;
  if (report.ok !== true || !info) return null;
  if (!isDriveFileId(driveFileId)) return null;
  if (typeof md5 !== "string" || !/^[0-9a-f]{32}$/.test(md5)) return null;
  const { bedTemp, layerHeight, usedG, minutes } = info;
  if (!Number.isSafeInteger(bedTemp) || !isNumber(layerHeight) || !isNumber(usedG)) return null;
  return {
    attempt,
    ok: true,
    driveFileId,
    md5,
    bedTemp: bedTemp as number,
    layerHeight,
    usedG,
    minutes: Number.isSafeInteger(minutes) ? (minutes as number) : null,
  };
}
