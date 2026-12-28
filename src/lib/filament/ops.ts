/**
 * スプールへの操作。読み込んだ内容をその場で書き換えるだけで、DBは触らない。
 * 保存は `store.ts` が排他区間の中で行う。入力の誤りは例外で返し、その場合は何も書かない。
 *
 * 引数は画面（Server Action）から届くので、型を信用せず `unknown` で受けて確かめる。
 */
import {
  cleanMemo,
  cleanText,
  DEFAULT_NET_G,
  formatJst,
  MAX_GROSS_G,
  MAX_JOB_KEY_LENGTH,
  MAX_NAME_LENGTH,
  MAX_NET_G,
  MAX_NOTE_LENGTH,
  MAX_TARE_G,
  MAX_USAGE_G,
  compareByTime,
  newId,
  normalizeColor,
  normalizeMaterial,
  parseDate,
  readNumber,
  todayJst,
  type FilamentDocument,
  type Spool,
  type Usage,
  type UsageSource,
  type Weighing,
} from "./calc.ts";

/** 入力を受けられないとき。メッセージはそのまま画面へ出す。 */
export class FilamentError extends Error {}

/** 指定されたスプールや記録が無い。 */
export class SpoolNotFound extends FilamentError {}

export type SpoolFields = Record<string, unknown>;

function find(document: FilamentDocument, spoolId: unknown): Spool {
  const spool = document.spools.find((item) => item.id === spoolId);
  if (!spool) throw new SpoolNotFound("指定されたスプールが見つかりません");
  return spool;
}

/** 日付を受ける。未指定は今日、読めない値と未来の日は断る。 */
function checkDate(value: unknown, today: string): string {
  if (!value) return today;
  const parsed = parseDate(value);
  if (parsed === null) throw new FilamentError("日付は YYYY-MM-DD で指定してください");
  if (parsed > today) throw new FilamentError("未来の日付は指定できません");
  return parsed;
}

function requireName(value: unknown): string {
  const name = cleanText(value, MAX_NAME_LENGTH);
  if (!name) throw new FilamentError("名前を入力してください");
  return name;
}

function requireNet(value: unknown): number {
  const net = readNumber(value, 1, MAX_NET_G);
  if (net === null) throw new FilamentError(`初期フィラメント量は1〜${MAX_NET_G}gで入力してください`);
  return net;
}

function requireTare(value: unknown): number {
  const tare = readNumber(value, 0, MAX_TARE_G);
  if (tare === null) throw new FilamentError(`空スプールの重さは0〜${MAX_TARE_G}gで入力してください`);
  return tare;
}

function requireGross(value: unknown): number {
  const gross = readNumber(value, 0, MAX_GROSS_G);
  if (gross === null) throw new FilamentError(`全体重量は0〜${MAX_GROSS_G}gの数値で入力してください`);
  return gross;
}

function weighingEntry(grossG: number, date: string, now: Date): Weighing {
  return { id: newId("w"), date, grossG, recordedAt: formatJst(now) };
}

/**
 * スプールを1本足す。`currentGrossG` があれば最初の計量として記録する（空スプールの重さが要る）。
 * 使用中がまだ無いときは、足したスプールを使用中にする。
 */
export function addSpool(document: FilamentDocument, fields: SpoolFields, now = new Date()): Spool {
  const today = todayJst(now);
  const name = requireName(fields.name);
  const netG = fields.netG == null ? DEFAULT_NET_G : requireNet(fields.netG);
  const tareG = fields.tareG == null ? null : requireTare(fields.tareG);

  const weighings: Weighing[] = [];
  if (fields.currentGrossG != null) {
    if (tareG === null) throw new FilamentError("いまの全体重量を入れるには、空スプールの重さも必要です");
    weighings.push(weighingEntry(requireGross(fields.currentGrossG), today, now));
  }

  const spool: Spool = {
    id: newId("s"),
    name,
    material: normalizeMaterial(fields.material),
    color: normalizeColor(fields.color),
    purchasedOn: fields.purchasedOn ? checkDate(fields.purchasedOn, today) : null,
    netG,
    tareG,
    archived: false,
    memo: cleanMemo(fields.memo),
    weighings,
    usages: [],
  };
  document.spools.push(spool);
  document.activeId ??= spool.id;
  return spool;
}

/** 送られた項目だけを直す。使い切りにしたスプールは使用中から外す。 */
export function updateSpool(document: FilamentDocument, spoolId: unknown, fields: SpoolFields, now = new Date()) {
  const spool = find(document, spoolId);
  if ("name" in fields) spool.name = requireName(fields.name);
  if ("material" in fields) spool.material = normalizeMaterial(fields.material);
  if ("color" in fields) spool.color = normalizeColor(fields.color);
  if ("purchasedOn" in fields) {
    spool.purchasedOn = fields.purchasedOn ? checkDate(fields.purchasedOn, todayJst(now)) : null;
  }
  if ("netG" in fields) spool.netG = requireNet(fields.netG);
  if ("tareG" in fields) spool.tareG = fields.tareG === null ? null : requireTare(fields.tareG);
  if ("memo" in fields) spool.memo = cleanMemo(fields.memo);
  if ("archived" in fields) {
    spool.archived = Boolean(fields.archived);
    if (spool.archived && document.activeId === spool.id) document.activeId = null;
  }
}

/** いま使っているスプールを選ぶ（null で外す）。使い切りは選べない。 */
export function setActive(document: FilamentDocument, spoolId: unknown) {
  if (spoolId === null) {
    document.activeId = null;
    return;
  }
  const spool = find(document, spoolId);
  if (spool.archived) throw new FilamentError("使い切りのスプールは使用中にできません");
  document.activeId = spool.id;
}

export function deleteSpool(document: FilamentDocument, spoolId: unknown) {
  const spool = find(document, spoolId);
  document.spools = document.spools.filter((item) => item !== spool);
  if (document.activeId === spool.id) document.activeId = null;
}

/** 秤で量った全体重量を記録する。以後の残量はこの値が基準になる。 */
export function recordWeighing(
  document: FilamentDocument,
  spoolId: unknown,
  grossG: unknown,
  date: unknown,
  now = new Date(),
) {
  const gross = requireGross(grossG);
  const weighedOn = checkDate(date, todayJst(now));
  const spool = find(document, spoolId);
  if (spool.tareG === null) {
    throw new FilamentError("計量には空スプールの重さが必要です。先にスプールの設定で入力してください");
  }
  spool.weighings = [...spool.weighings, weighingEntry(gross, weighedOn, now)].sort(compareByTime);
}

export function removeWeighing(document: FilamentDocument, spoolId: unknown, weighingId: unknown) {
  const spool = find(document, spoolId);
  const kept = spool.weighings.filter((entry) => entry.id !== weighingId);
  if (kept.length === spool.weighings.length) throw new SpoolNotFound("指定された計量の記録が見つかりません");
  spool.weighings = kept;
}

function appendUsage(
  spool: Spool,
  grams: number,
  date: string,
  note: unknown,
  now: Date,
  source: UsageSource = "manual",
  jobKey: string | null = null,
) {
  const entry: Usage = {
    id: newId("u"),
    date,
    grams,
    note: cleanText(note, MAX_NOTE_LENGTH),
    recordedAt: formatJst(now),
    source,
    jobKey,
  };
  spool.usages = [...spool.usages, entry].sort(compareByTime);
}

/** 印刷で使った量（スライサーが出すg数）を記録する。 */
export function recordUsage(
  document: FilamentDocument,
  spoolId: unknown,
  grams: unknown,
  date: unknown,
  note: unknown,
  now = new Date(),
) {
  const used = readNumber(grams, 0.1, MAX_USAGE_G);
  if (used === null) throw new FilamentError(`使った量は0.1〜${MAX_USAGE_G}gの数値で入力してください`);
  const usedOn = checkDate(date, todayJst(now));
  appendUsage(find(document, spoolId), used, usedOn, note, now);
}

export type AutoUsageOutcome = "recorded" | "duplicate" | "no_active_spool" | "invalid";

/**
 * 造形の完了・停止で、使用中のスプールへ使用量を記録する。呼び出し元はプリンター連携（#7）。
 * 同じ `jobKey` はどのスプールにあっても二重に引かない。
 */
export function recordAutoUsage(
  document: FilamentDocument,
  input: { grams: unknown; jobKey: unknown; jobName?: unknown; estimated?: boolean },
  now = new Date(),
): AutoUsageOutcome {
  const used = readNumber(input.grams, 0.1, MAX_USAGE_G);
  const key = cleanText(input.jobKey, MAX_JOB_KEY_LENGTH);
  if (used === null || !key) return "invalid";
  if (document.spools.some((spool) => spool.usages.some((usage) => usage.jobKey === key))) return "duplicate";
  if (document.activeId === null) return "no_active_spool";
  appendUsage(
    find(document, document.activeId),
    used,
    todayJst(now),
    input.jobName,
    now,
    input.estimated ? "auto_estimate" : "auto",
    key,
  );
  return "recorded";
}

export function removeUsage(document: FilamentDocument, spoolId: unknown, usageId: unknown) {
  const spool = find(document, spoolId);
  const kept = spool.usages.filter((entry) => entry.id !== usageId);
  if (kept.length === spool.usages.length) throw new SpoolNotFound("指定された使用量の記録が見つかりません");
  spool.usages = kept;
}
