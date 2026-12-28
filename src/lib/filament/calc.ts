/**
 * フィラメントの値の整え方と残量の計算。kurashio の `backend/filament.py` を移植したもの。
 *
 *   残量 = 最後の計量の全体重量 − 空スプールの重さ − その計量より後の使用量
 *   計量がまだ無いとき: 残量 = 初期フィラメント量 − 使用量
 *
 * **計算の決まりは変えない。** 同じデータなら kurashio と同じ残量になる必要があるので、
 * 丸め方も Python の `round()`（偶数丸め）に合わせている。
 */

export const MATERIALS = ["PLA", "PETG", "ABS", "TPU", "その他"] as const;
export type Material = (typeof MATERIALS)[number];

export const USAGE_SOURCES = ["manual", "auto", "auto_estimate"] as const;
export type UsageSource = (typeof USAGE_SOURCES)[number];

export const DEFAULT_NET_G = 1000;
export const MAX_NAME_LENGTH = 60;
export const MAX_NOTE_LENGTH = 60;
export const MAX_MEMO_LENGTH = 500;
export const MAX_JOB_KEY_LENGTH = 200;
const MAX_ID_LENGTH = 64;

export const MAX_NET_G = 10000;
export const MAX_TARE_G = 2000;
export const MAX_GROSS_G = 12000;
export const MAX_USAGE_G = 5000;

/** 残量がこの割合（%）を下回ったら「残りわずか」 */
export const LOW_PERCENT = 10;

export type Weighing = {
  id: string;
  date: string;
  grossG: number;
  /** `YYYY-MM-DDTHH:MM:SS+09:00`。読めない値は空文字（いちばん古い扱い） */
  recordedAt: string;
};

export type Usage = {
  id: string;
  date: string;
  grams: number;
  note: string;
  recordedAt: string;
  source: UsageSource;
  jobKey: string | null;
};

export type Spool = {
  id: string;
  name: string;
  material: Material;
  color: string | null;
  purchasedOn: string | null;
  netG: number;
  tareG: number | null;
  archived: boolean;
  memo: string;
  /** `(date, recordedAt)` の古い順。同じ値は登録した順 */
  weighings: Weighing[];
  usages: Usage[];
};

export type FilamentDocument = { activeId: string | null; spools: Spool[] };

// --- 値の読み取り -------------------------------------------------------------

/** Python の `round(x, 1)`。ちょうど中間になるのは 2進で正確な .25 / .75 だけで、そこは偶数へ寄せる。 */
export function round1(value: number): number {
  if (Number.isInteger(value * 4) && !Number.isInteger(value * 2)) {
    const lower = Math.floor(value * 10);
    return (lower % 2 === 0 ? lower : lower + 1) / 10;
  }
  return Number(value.toFixed(1));
}

/** Python の `round(x)`（中間は偶数へ）。 */
function roundInt(value: number): number {
  const lower = Math.floor(value);
  const rest = value - lower;
  if (rest === 0.5) return lower % 2 === 0 ? lower : lower + 1;
  return rest > 0.5 ? lower + 1 : lower;
}

/** 文字数はコードポイントで数える（kurashio・DBの列と同じ数え方）。 */
function truncate(text: string, limit: number): string {
  return Array.from(text).slice(0, limit).join("");
}

export function cleanText(value: unknown, limit: number): string {
  if (typeof value !== "string") return "";
  return truncate(value.normalize("NFKC").split(/\s+/).filter(Boolean).join(" "), limit);
}

/** 自由記述のメモ。改行は残し、`℃` などの表記も変えない（NFKCをかけない）。 */
export function cleanMemo(value: unknown): string {
  if (typeof value !== "string") return "";
  return truncate(value.replace(/\r\n?/g, "\n").trim(), MAX_MEMO_LENGTH);
}

/** `low` 以上 `high` 以下の数値だけを返す（真偽値・NaN・範囲外は null）。小数1桁へ丸める。 */
export function readNumber(value: unknown, low: number, high: number): number | null {
  let number: number;
  if (typeof value === "number") number = value;
  else if (typeof value === "string" && value.trim()) number = Number(value.trim());
  else return null;
  if (!Number.isFinite(number) || number < low || number > high) return null;
  return round1(number);
}

export function parseDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(time)) return null;
  return new Date(time).toISOString().slice(0, 10) === value ? value : null;
}

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 秒までの日本時間の表記。登録日時の前後は、この文字列の大小で比べる。 */
export function formatJst(date: Date): string {
  return `${new Date(date.getTime() + JST_OFFSET_MS).toISOString().slice(0, 19)}+09:00`;
}

export function todayJst(now: Date = new Date()): string {
  return formatJst(now).slice(0, 10);
}

/** 登録日時。読めないときは空文字（並べ替えでいちばん古い扱い）。タイムゾーンが無ければ日本時間。 */
function parseRecordedAt(value: unknown): string {
  if (typeof value !== "string") return "";
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?$/.exec(value);
  if (!match || !parseDate(match[1])) return "";
  const time = Date.parse(`${match[1]}T${match[2] ?? "00:00"}${match[3] ?? "+09:00"}`);
  return Number.isNaN(time) ? "" : formatJst(new Date(time));
}

export function newId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return prefix + Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function uniqueId(raw: unknown, prefix: string, used: Set<string>): string {
  let candidate = cleanText(raw, MAX_ID_LENGTH);
  while (!candidate || used.has(candidate)) candidate = newId(prefix);
  used.add(candidate);
  return candidate;
}

// --- 正規化 -------------------------------------------------------------------

type Raw = Record<string, unknown>;

export function isRecord(value: unknown): value is Raw {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function records(value: unknown): Raw[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

export function compareByTime(
  a: { date: string; recordedAt: string },
  b: { date: string; recordedAt: string },
): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.recordedAt !== b.recordedAt) return a.recordedAt < b.recordedAt ? -1 : 1;
  return 0;
}

function normalizeWeighings(raw: unknown): Weighing[] {
  const used = new Set<string>();
  const entries: Weighing[] = [];
  for (const item of records(raw)) {
    const date = parseDate(item.date);
    const grossG = readNumber(item.gross_g, 0, MAX_GROSS_G);
    if (date === null || grossG === null) continue;
    entries.push({ id: uniqueId(item.id, "w", used), date, grossG, recordedAt: parseRecordedAt(item.recorded_at) });
  }
  return entries.sort(compareByTime);
}

function normalizeUsages(raw: unknown): Usage[] {
  const used = new Set<string>();
  const entries: Usage[] = [];
  for (const item of records(raw)) {
    const date = parseDate(item.date);
    const grams = readNumber(item.grams, 0.1, MAX_USAGE_G);
    if (date === null || grams === null) continue;
    entries.push({
      id: uniqueId(item.id, "u", used),
      date,
      grams,
      note: cleanText(item.note, MAX_NOTE_LENGTH),
      recordedAt: parseRecordedAt(item.recorded_at),
      // 古い記録には無い。無ければ手入力として読む
      source: USAGE_SOURCES.find((source) => source === item.source) ?? "manual",
      jobKey: cleanText(item.job_key, MAX_JOB_KEY_LENGTH) || null,
    });
  }
  return entries.sort(compareByTime);
}

export function normalizeMaterial(value: unknown): Material {
  const text = cleanText(value, 20);
  return MATERIALS.find((material) => material === text) ?? "その他";
}

export function normalizeColor(value: unknown): string | null {
  const text = cleanText(value, 7);
  return /^#[0-9a-fA-F]{6}$/.test(text) ? text.toUpperCase() : null;
}

function normalizeSpool(raw: Raw, usedIds: Set<string>): Spool | null {
  const name = cleanText(raw.name, MAX_NAME_LENGTH);
  if (!name) return null;
  return {
    id: uniqueId(raw.id, "s", usedIds),
    name,
    material: normalizeMaterial(raw.material),
    color: normalizeColor(raw.color),
    purchasedOn: parseDate(raw.purchased_on),
    netG: readNumber(raw.net_g, 1, MAX_NET_G) ?? DEFAULT_NET_G,
    tareG: readNumber(raw.tare_g, 0, MAX_TARE_G),
    archived: Boolean(raw.archived),
    memo: cleanMemo(raw.memo),
    weighings: normalizeWeighings(raw.weighings),
    usages: normalizeUsages(raw.usages),
  };
}

/**
 * kurashio の `filament_spools`（`{"active_id","spools"}`）を整える。
 * 使用中のスプールが消えている・使い切りになっているときは、使用中を外す。
 */
export function normalizeDocument(raw: unknown): FilamentDocument {
  const source = isRecord(raw) ? raw : {};
  const usedIds = new Set<string>();
  const spools = records(source.spools).flatMap((item) => normalizeSpool(item, usedIds) ?? []);
  const activeId = cleanText(source.active_id, MAX_ID_LENGTH);
  const active = spools.find((spool) => spool.id === activeId);
  return { activeId: active && !active.archived ? active.id : null, spools };
}

// --- 残量の計算 ---------------------------------------------------------------

/** 残量の基準にする計量。空スプールの重さが分からないときは基準にできない。 */
export function latestWeighing(spool: Spool): Weighing | null {
  if (spool.tareG === null || spool.weighings.length === 0) return null;
  // 日付・登録時刻が同じなら、あとに入れたほうを新しいとみなす（整列は安定なので末尾が最新）
  return [...spool.weighings].sort(compareByTime).at(-1) ?? null;
}

/**
 * この使用量を残量から引くか。基準の計量より後のものだけ引く。
 * 同じ日の前後は登録した時刻で決める。
 */
export function isCounted(usage: Usage, weighing: Weighing | null): boolean {
  return weighing === null || compareByTime(usage, weighing) >= 0;
}

/** 計量した全体重量から空スプールを引いた、その時点のフィラメント量。0を下回らない。 */
export function weighingNetG(spool: Spool, weighing: Weighing): number {
  return Math.max(round1(weighing.grossG - (spool.tareG ?? 0)), 0);
}

export type Level = "ok" | "low" | "empty";

export type Remaining = {
  remainingG: number;
  percent: number;
  level: Level;
  base:
    | { kind: "weighing"; grossG: number; netG: number; date: string }
    | { kind: "initial"; grossG: null; netG: number; date: null };
  usedSinceG: number;
  usedSinceCount: number;
};

export function computeRemaining(spool: Spool): Remaining {
  const weighing = latestWeighing(spool);
  const base: Remaining["base"] = weighing
    ? { kind: "weighing", grossG: weighing.grossG, netG: weighingNetG(spool, weighing), date: weighing.date }
    : { kind: "initial", grossG: null, netG: spool.netG, date: null };

  const counted = spool.usages.filter((usage) => isCounted(usage, weighing));
  const usedSinceG = round1(counted.reduce((sum, usage) => sum + usage.grams, 0));
  const remainingG = Math.max(round1(base.netG - usedSinceG), 0);
  const percent = roundInt(Math.min(remainingG / spool.netG, 1) * 100);
  const level: Level = remainingG <= 0 ? "empty" : percent < LOW_PERCENT ? "low" : "ok";

  return { remainingG, percent, level, base, usedSinceG, usedSinceCount: counted.length };
}

export type SpoolView = Omit<Spool, "weighings" | "usages"> &
  Remaining & {
    active: boolean;
    /** 新しい順 */
    weighings: (Weighing & { netG: number | null })[];
    /** 新しい順 */
    usages: (Usage & { counted: boolean })[];
  };

export function buildSpoolView(spool: Spool, active: boolean): SpoolView {
  const weighing = latestWeighing(spool);
  return {
    ...spool,
    ...computeRemaining(spool),
    active,
    weighings: [...spool.weighings]
      .reverse()
      .map((entry) => ({ ...entry, netG: spool.tareG === null ? null : weighingNetG(spool, entry) })),
    usages: [...spool.usages].reverse().map((entry) => ({ ...entry, counted: isCounted(entry, weighing) })),
  };
}

/** 画面へ渡す一覧。使い切りは末尾へ寄せ、それ以外は登録した順。 */
export function buildViews(document: FilamentDocument): SpoolView[] {
  return document.spools
    .map((spool) => buildSpoolView(spool, spool.id === document.activeId))
    .sort((a, b) => Number(a.archived) - Number(b.archived));
}
