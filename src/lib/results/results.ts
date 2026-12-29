// 印刷の結果（出来・はめ合い）の入力と表示の決まりごと。DBもネットワークも触らない。

export const MAX_PHOTO_BYTES = 500 * 1024;
export const MAX_PHOTOS_PER_PRINT = 6;
/** 写真全体の上限。DBの毎日のバックアップ（30日分）にそのまま乗るので、大きくしない */
export const MAX_TOTAL_PHOTO_BYTES = 100 * 1024 * 1024;

export const OUTCOMES = {
  success: ["成功", "bg-emerald-100 text-emerald-800"],
  flawed: ["難あり", "bg-amber-100 text-amber-800"],
  failed: ["失敗", "bg-red-100 text-red-800"],
  // 造形の失敗ではなく、途中でやめた印刷
  aborted: ["中断", "bg-slate-200 text-slate-700"],
} as const;
export type Outcome = keyof typeof OUTCOMES;
/** 「記録しない」を選んだ印刷。未記入の一覧に出さない */
export const SKIPPED = "skipped";

export const VERDICTS = {
  no_fit: ["入らない", "bg-red-100 text-red-800"],
  tight: ["きつい", "bg-amber-100 text-amber-800"],
  just: ["ちょうど", "bg-emerald-100 text-emerald-800"],
  loose: ["ゆるい", "bg-blue-100 text-blue-800"],
} as const;
export type Verdict = keyof typeof VERDICTS;

export const isOutcome = (value: unknown): value is Outcome => typeof value === "string" && Object.hasOwn(OUTCOMES, value);
export const isVerdict = (value: unknown): value is Verdict => typeof value === "string" && Object.hasOwn(VERDICTS, value);

/** 画面にそのまま出す文面 */
export class ResultError extends Error {}

export function parseResult(get: (key: string) => unknown): { outcome: Outcome; resultMemo: string | null } {
  const outcome = get("outcome");
  if (!isOutcome(outcome)) throw new ResultError("出来を選んでください");
  const memo = String(get("memo") ?? "").trim();
  if (memo.length > 5000) throw new ResultError("メモは5000文字までです");
  return { outcome, resultMemo: memo || null };
}

/** 手で登録する印刷の日（`YYYY-MM-DD`、日本時間）。時刻は持たないので、正午にして日がずれないようにする。空は指定なし（null） */
export function parsePrintDate(value: unknown, now: Date): Date | null {
  const text = String(value ?? "");
  if (!text) return null;
  const date = new Date(`${text}T12:00:00+09:00`);
  // 2月30日のような無い日は、別の日に繰り上がるので書き戻して比べる
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    throw new ResultError("印刷日を入力してください");
  }
  if (text < "2000-01-01") throw new ResultError("印刷日は2000年以降にしてください");
  if (text > new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10)) {
    throw new ResultError("印刷日に先の日付は選べません");
  }
  return date;
}

export const UNDATED_LABEL = "日付の指定なし";

/** 手で登録した記録に保存する日付の列。日付の指定が無いときは、列を空にできないので登録した時刻を仮に入れる */
export function printDateColumns(date: Date | null, now: Date) {
  return { startedAt: date ?? now, endedAt: date ?? now, undated: date === null };
}

/** 全角の数字と小数点も受ける。小数第3位まで */
function millimeters(value: unknown, label: string, min: number, max: number): number {
  const text = String(value ?? "").normalize("NFKC").trim();
  const number = /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
  if (!(number >= min && number <= max)) throw new ResultError(`${label}は${min}〜${max}の数字で入力してください`);
  return Math.round(number * 1000) / 1000;
}

export type FitInput = { partner: string; designMm: number; clearanceMm: number; verdict: Verdict };

export function parseFit(get: (key: string) => unknown): FitInput {
  // 全角・半角や空白の違いで、同じ相手が分かれないようにする
  const partner = String(get("partner") ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
  if (!partner) throw new ResultError("相手を入力してください");
  if (partner.length > 60) throw new ResultError("相手は60文字までです");
  const designMm = millimeters(get("designMm"), "設計寸法", 0, 1000);
  // 締まりばめは隙間がマイナスになる
  const clearanceMm = millimeters(get("clearanceMm"), "片側の隙間", -5, 5);
  const verdict = get("verdict");
  if (!isVerdict(verdict)) throw new ResultError("判定を選んでください");
  return { partner, designMm, clearanceMm, verdict };
}

/** 相手ごとにまとめ、隙間の小さい順に並べる。`just` は「ちょうど」だった隙間（重複なし） */
export function groupFits<T extends Omit<FitInput, "verdict"> & { verdict: string }>(fits: T[]) {
  const groups = new Map<string, T[]>();
  for (const fit of fits) {
    const key = fit.partner.toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), fit]);
  }
  return [...groups.values()]
    .map((items) => {
      const sorted = items.sort((a, b) => a.clearanceMm - b.clearanceMm || a.designMm - b.designMm);
      const just = [...new Set(sorted.filter((fit) => fit.verdict === "just").map((fit) => fit.clearanceMm))];
      return { partner: sorted[0].partner, just, fits: sorted };
    })
    .sort((a, b) => a.partner.localeCompare(b.partner, "ja"));
}

/** `0.10`。小数第2位までそろえ、第3位は要るときだけ出す */
export function formatMm(value: number): string {
  const fixed = value.toFixed(3);
  return fixed.endsWith("0") ? fixed.slice(0, -1) : fixed;
}
