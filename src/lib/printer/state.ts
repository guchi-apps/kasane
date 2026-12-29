/**
 * プリンター（Bambu Lab A1 mini）の状態の正規化・鮮度・遷移の判定。DBには触らない。
 *
 * 収集（`collector/bambu_collector.py`）は、差分で届く MQTT の `print` を1つの全状態へ重ねて送ってくる。
 * ここは受け取った内容から「いまの状態」と「使用量を引くかどうか」を決める。
 *
 * **古い値を現在値として返さない。** 最後の受信から `STALE_SECONDS` を超えたら収集が止まっているとみなす。
 * その間に終わった造形は「いま終わった」と扱わない（`applyPost` の `gap`）。
 */
import { cleanText, formatJst, MAX_USAGE_G, round1 } from "../filament/calc.ts";

export const STALE_SECONDS = 180;
export const MAX_REPORT_BYTES = 200_000;
export const MAX_JOB_FILAMENT_BYTES = 20_000;
const MAX_JOB_FILAMENTS = 16;
const MAX_JOB_KEY_LENGTH = 200;
const MAX_JOB_NAME_LENGTH = 255;

/** `gcode_state` → 画面向けの状態。知らない値は "unknown" */
const STATE_MAP: Record<string, PrinterState> = {
  IDLE: "idle",
  INIT: "preparing",
  SLICING: "preparing",
  PREPARE: "preparing",
  RUNNING: "printing",
  PAUSE: "paused",
  FINISH: "finished",
  FAILED: "failed",
};

/** 全状態にこれらが無いときは、項目名が変わった疑いがある（収集側の `EXPECTED_KEYS` と揃える） */
export const EXPECTED_KEYS = [
  "gcode_state",
  "mc_percent",
  "mc_remaining_time",
  "layer_num",
  "total_layer_num",
  "subtask_name",
  "nozzle_temper",
  "nozzle_target_temper",
  "bed_temper",
  "bed_target_temper",
  "spd_lvl",
  "print_error",
  "hms",
  "ams",
];

const SPEED_MODES: Record<number, string> = { 1: "silent", 2: "standard", 3: "sport", 4: "ludicrous" };
const HMS_SEVERITIES: Record<number, string> = { 1: "fatal", 2: "serious", 3: "common", 4: "info" };

export type PrinterState = "idle" | "preparing" | "printing" | "paused" | "finished" | "failed" | "unknown";

export const isActive = (state: PrinterState | undefined) =>
  state === "preparing" || state === "printing" || state === "paused";

export type JobFilament = {
  jobKey: string;
  name: string;
  totalGrams: number;
  filaments: { slot: number | null; material: string | null; color: string | null; usedGrams: number }[];
};

export type Snapshot = {
  state: PrinterState;
  rawState: string | null;
  job: {
    name: string | null;
    progressPercent: number | null;
    layer: number | null;
    totalLayers: number | null;
    remainingMinutes: number | null;
    estimatedFinishAt: string | null;
    filament: JobFilament | null;
    /** 収集が印刷1回ごとに付ける番号。停止の相手を見分ける。古い保存内容には無い */
    printKey?: string | null;
  };
  nozzle: { temperature: number | null; target: number | null };
  bed: { temperature: number | null; target: number | null };
  speed: { level: number | null; mode: string | null };
  ams: Ams;
  errors: { printError: { code: string; raw: number } | null; hms: { code: string; severity: string | null }[] };
};

type Tray = {
  slot: number | null;
  empty: boolean;
  material: string | null;
  brand: string | null;
  color: string | null;
  remainPercent: number | null;
};

type Ams = {
  connected: boolean;
  units: { id: number | null; humidity: number | null; slots: Tray[] }[];
  activeSource: "external" | "ams" | "none";
  activeSlot: number | null;
  externalSpool: Tray | null;
};

/** 保存する最新の1件 */
export type PrinterRecord = {
  receivedAt: string;
  connected: boolean;
  lastMessageAt: string | null;
  /** 受信が途切れたあと、全状態をまだ受け取り直していない */
  gap: boolean;
  snapshot: Snapshot | null;
  /** 完了・停止を「取り出した」で確認済み */
  acknowledged: boolean;
  /** 最後に終わりを見届けた印刷の番号と終わり方。収集は終わると番号を消すので、停止の結果を確かめるために残す */
  ended?: { printKey: string; state: "finished" | "failed" } | null;
};

export type PrinterPost = {
  connected: boolean;
  lastMessageAt?: unknown;
  /** プリンターに繋がっていないときは無い */
  report?: Record<string, unknown> | null;
  jobFilament?: unknown;
  printKey?: unknown;
};

export type UsageToDeduct = { jobKey: string; name: string; grams: number; estimated: boolean };

type Raw = Record<string, unknown>;

const isRaw = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);

/** 数値として読めるものだけ（真偽値・空文字・NaNは除く） */
function number(value: unknown): number | null {
  if (typeof value !== "number" && !(typeof value === "string" && value.trim())) return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
}

function integer(value: unknown): number | null {
  const result = number(value);
  return result === null ? null : Math.trunc(result);
}

function temperature(value: unknown): number | null {
  const result = number(value);
  return result === null ? null : round1(result);
}

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

const hex = (value: number) => (value & 0xffff).toString(16).toUpperCase().padStart(4, "0");

/** `RRGGBB` / `RRGGBBAA` を `#RRGGBB` へ */
function hexColor(value: unknown): string | null {
  const raw = text(value);
  return raw && /^([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(raw) ? `#${raw.slice(0, 6).toUpperCase()}` : null;
}

function tray(raw: unknown): Tray | null {
  if (!isRaw(raw)) return null;
  const material = text(raw.tray_type);
  const remain = integer(raw.remain);
  return {
    slot: integer(raw.id),
    empty: material === null,
    material,
    brand: text(raw.tray_sub_brands),
    color: material ? hexColor(raw.tray_color) : null,
    // -1 は「読めない」、外付けスプールの 0 は「追跡していない」。残量0%とは読ませない
    remainPercent: remain !== null && remain >= 1 && remain <= 100 ? remain : null,
  };
}

function normalizeAms(rawAms: unknown, rawExternal: unknown): Ams {
  const units: Ams["units"] = [];
  let now: string | null = null;
  if (isRaw(rawAms)) {
    now = text(rawAms.tray_now);
    for (const unit of Array.isArray(rawAms.ams) ? rawAms.ams : []) {
      if (!isRaw(unit)) continue;
      const trays: unknown[] = Array.isArray(unit.tray) ? unit.tray : [];
      units.push({
        id: integer(unit.id),
        humidity: integer(unit.humidity),
        slots: trays.map(tray).filter((item) => item !== null),
      });
    }
  }
  // tray_now: "254" は外付けスプール、"255" は未選択、それ以外はAMSのスロット番号
  let activeSource: Ams["activeSource"] = "none";
  let activeSlot: number | null = null;
  if (now === "254") activeSource = "external";
  else if (now !== null && /^\d+$/.test(now) && Number(now) < 254) {
    activeSource = "ams";
    activeSlot = Number(now);
  }
  const external = tray(rawExternal);
  return {
    connected: units.length > 0,
    units,
    activeSource,
    activeSlot,
    externalSpool: external && !external.empty ? external : null,
  };
}

const grams = (value: unknown): number | null => {
  const result = typeof value === "boolean" ? null : number(value);
  return result !== null && result > 0 && result <= MAX_USAGE_G ? Math.round(result * 100) / 100 : null;
};

/**
 * 収集が3mfから読んだ使用量（スライサーの予定値）。**いまのジョブ名と一致しないものは捨てる**
 * （前のジョブの値を、次のジョブの使用量にしないため）。
 */
export function normalizeJobFilament(raw: unknown, jobName: string | null): JobFilament | null {
  if (!isRaw(raw)) return null;
  // 比べる相手（ジョブ名）と記録する側（`recordAutoUsage`）と同じ整え方にする。
  // 長すぎる jobKey は切り詰めずに捨てる（末尾の開始時刻が落ちると、別の造形と同じになる）
  const jobKey = cleanText(raw.job_key, MAX_JOB_KEY_LENGTH + 1);
  const name = cleanText(raw.name, MAX_JOB_NAME_LENGTH);
  if (!jobKey || jobKey.length > MAX_JOB_KEY_LENGTH || !name) return null;
  if (jobName !== null && name !== jobName) return null;

  const filaments: JobFilament["filaments"] = [];
  for (const item of Array.isArray(raw.filaments) ? raw.filaments.slice(0, MAX_JOB_FILAMENTS) : []) {
    if (!isRaw(item)) continue;
    const used = grams(item.used_g);
    if (used === null) continue;
    filaments.push({
      slot: integer(item.id),
      material: text(item.type),
      color: hexColor((text(item.color) ?? "").replace(/^#/, "")),
      usedGrams: used,
    });
  }
  const total = round1(filaments.reduce((sum, item) => sum + item.usedGrams, 0));
  if (total <= 0 || total > MAX_USAGE_G) return null;
  return { jobKey, name, totalGrams: total, filaments };
}

/** `observedAt` はプリンターから最後にメッセージを受けた時刻。終了の目安はここから数える */
export function buildSnapshot(report: Raw, observedAt: Date, jobFilament?: unknown, printKey?: unknown): Snapshot {
  const rawState = text(report.gcode_state);
  const state = STATE_MAP[rawState ?? ""] ?? "unknown";
  const remaining = integer(report.mc_remaining_time);
  const remainingMinutes = isActive(state) && remaining !== null && remaining > 0 ? remaining : null;
  const percent = integer(report.mc_percent);
  const printError = integer(report.print_error);
  const speed = integer(report.spd_lvl);
  const name = cleanText(text(report.subtask_name) ?? text(report.gcode_file), MAX_JOB_NAME_LENGTH) || null;
  const hms: Snapshot["errors"]["hms"] = [];
  for (const item of Array.isArray(report.hms) ? report.hms : []) {
    if (!isRaw(item)) continue;
    const attr = integer(item.attr);
    const code = integer(item.code);
    if (attr === null || code === null) continue;
    hms.push({
      code: `HMS_${hex(attr >>> 16)}_${hex(attr)}_${hex(code >>> 16)}_${hex(code)}`,
      severity: HMS_SEVERITIES[(code >>> 16) & 0xffff] ?? null,
    });
  }
  return {
    state,
    rawState,
    job: {
      name,
      progressPercent: percent !== null && percent >= 0 && percent <= 100 ? percent : null,
      layer: integer(report.layer_num),
      totalLayers: integer(report.total_layer_num),
      remainingMinutes,
      estimatedFinishAt:
        remainingMinutes === null ? null : formatJst(new Date(observedAt.getTime() + remainingMinutes * 60_000)),
      filament: normalizeJobFilament(jobFilament, name),
      printKey: typeof printKey === "string" && /^[0-9a-f]{32}$/.test(printKey) ? printKey : null,
    },
    nozzle: { temperature: temperature(report.nozzle_temper), target: temperature(report.nozzle_target_temper) },
    bed: { temperature: temperature(report.bed_temper), target: temperature(report.bed_target_temper) },
    speed: { level: speed, mode: speed === null ? null : (SPEED_MODES[speed] ?? null) },
    ams: normalizeAms(report.ams, report.vt_tray),
    errors: {
      printError: printError ? { code: `${hex(printError >>> 16)}_${hex(printError)}`, raw: printError } : null,
      hms,
    },
  };
}

export type TransitionEvent = "finished" | "failed" | "paused" | "error";

function errorCodes(snapshot: Snapshot): Set<string> {
  const codes = new Set<string>();
  if (snapshot.errors.printError) codes.add(snapshot.errors.printError.code);
  for (const entry of snapshot.errors.hms) {
    if (entry.severity === "fatal" || entry.severity === "serious") codes.add(entry.code);
  }
  return codes;
}

/** 前回には無かったエラーのコード。前回が無いときは比べられないので空 */
export function detectNewErrors(previous: Snapshot | null, current: Snapshot): string[] {
  if (!previous) return [];
  const known = errorCodes(previous);
  return [...errorCodes(current)].filter((code) => !known.has(code));
}

/** 前回が無いときは何も出さない（完了済みのジョブを「いま完了した」と扱わない） */
export function detectEvents(previous: Snapshot | null, current: Snapshot): TransitionEvent[] {
  if (!previous) return [];
  const events: TransitionEvent[] = [];
  if (previous.state !== current.state) {
    if (current.state === "finished" && isActive(previous.state)) events.push("finished");
    else if (current.state === "failed" && isActive(previous.state)) events.push("failed");
    else if (current.state === "paused" && isActive(previous.state)) events.push("paused");
  }
  if (detectNewErrors(previous, current).length > 0) events.push("error");
  return events;
}

/**
 * 造形が終わった（止まった）遷移のときだけ、使用中のスプールから引く量を返す。
 * 完了は予定値そのまま、停止は進捗率で按分した概算。使うフィラメントが1色のときだけ。
 */
export function detectUsage(previous: Snapshot | null, current: Snapshot): UsageToDeduct | null {
  if (!previous || !isActive(previous.state)) return null;
  if (current.state !== "finished" && current.state !== "failed") return null;
  const filament = current.job.filament;
  if (!filament || filament.filaments.length !== 1) return null;

  let used = filament.totalGrams;
  const estimated = current.state === "failed";
  if (estimated) {
    const percent = current.job.progressPercent;
    if (percent === null || percent <= 0) return null;
    used = round1((filament.totalGrams * percent) / 100);
  }
  if (used < 0.1) return null;
  return {
    jobKey: filament.jobKey,
    name: filament.name.replace(/(\.gcode)?\.3mf$/i, "") || filament.name,
    grams: used,
    estimated,
  };
}

const secondsSince = (from: string, now: Date) => Math.floor((now.getTime() - Date.parse(from)) / 1000);

/**
 * 収集からの送信を、保存してある1件へ重ねる。`before` は比べてよい直前の状態で、
 * 収集が止まっていた（受信が途切れた）あとの最初の全状態では null になる。
 *
 * 途切れた印（`gap`）は全状態が届くまで持ち越す。収集の再起動直後は、全状態より先に
 * `connected: false` だけが届くため。
 */
export function applyPost(previous: PrinterRecord | null, post: PrinterPost, now: Date) {
  const gap = previous !== null && (previous.gap || secondsSince(previous.receivedAt, now) > STALE_SECONDS);
  const report = post.report ?? null;
  let snapshot = previous?.snapshot ?? null;
  let lastMessageAt = previous?.lastMessageAt ?? null;
  let before: Snapshot | null = null;
  let continuous = false;

  if (report) {
    const parsed = typeof post.lastMessageAt === "string" ? Date.parse(post.lastMessageAt) : NaN;
    const observedAt = Number.isNaN(parsed) ? now : new Date(parsed);
    // プリンターとの接続や受信が途切れているあいだに、次の印刷が始まって終わることがある
    continuous =
      previous !== null &&
      previous.connected &&
      previous.lastMessageAt !== null &&
      observedAt.getTime() - Date.parse(previous.lastMessageAt) <= STALE_SECONDS * 1000;
    lastMessageAt = formatJst(observedAt);
    snapshot = buildSnapshot(report, observedAt, post.jobFilament, post.printKey);
    if (!gap) before = previous?.snapshot ?? null;
  }

  // 直前まで動いていた印刷の終わりだけを残す。受信が途切れたあとは、どの印刷の終わりか分からない
  const endedKey = continuous && before && isActive(before.state) ? before.job.printKey : null;
  const ended =
    endedKey && (snapshot?.state === "finished" || snapshot?.state === "failed")
      ? { printKey: endedKey, state: snapshot.state }
      : (previous?.ended ?? null);

  const record: PrinterRecord = {
    receivedAt: formatJst(now),
    connected: post.connected,
    lastMessageAt,
    gap: report ? false : gap,
    snapshot,
    // 次の造形が始まったら確認を外す
    acknowledged: report && isActive(snapshot?.state) ? false : (previous?.acknowledged ?? false),
    ended,
  };
  return {
    record,
    before,
    events: before && snapshot ? detectEvents(before, snapshot) : [],
    newErrors: snapshot ? detectNewErrors(before, snapshot) : [],
    usage: before && snapshot ? detectUsage(before, snapshot) : null,
  };
}

export type Connection = "no_data" | "online" | "printer_offline" | "collector_stale";

/** 画面向けの形。現在値（`printer`）は `online` のときだけ入れる */
export function buildView(record: PrinterRecord | null, now: Date) {
  if (!record) {
    return { connection: "no_data" as Connection, ageSeconds: null, printer: null, lastKnown: null, acknowledged: false };
  }
  const ageSeconds = secondsSince(record.receivedAt, now);
  const connection: Connection =
    ageSeconds > STALE_SECONDS ? "collector_stale" : record.connected ? "online" : "printer_offline";
  return {
    connection,
    ageSeconds,
    printer: connection === "online" ? record.snapshot : null,
    lastKnown: connection === "online" ? null : record.snapshot,
    acknowledged: record.acknowledged,
  };
}

export type PrinterView = ReturnType<typeof buildView>;

/**
 * AIDE向けの応答（`GET /api/internal/printer`）。クラシオの `/api/internal/bambu/printer` と同じ項目名で返す。
 * 造形の識別子（`job.filament`・`job.printKey`）は出さない。
 */
export function buildReadResponse(record: PrinterRecord | null, now: Date) {
  const view = buildView(record, now);
  const strip = (snapshot: Snapshot | null) => {
    if (!snapshot) return null;
    const { name, progressPercent, layer, totalLayers, remainingMinutes, estimatedFinishAt } = snapshot.job;
    return { ...snapshot, job: { name, progressPercent, layer, totalLayers, remainingMinutes, estimatedFinishAt } };
  };
  return {
    fetchedAt: formatJst(now),
    staleThresholdSeconds: STALE_SECONDS,
    configured: record !== null,
    connection: view.connection,
    online: view.connection === "online",
    stale: view.connection === "no_data" || view.connection === "collector_stale",
    lastUpdateAt: record?.receivedAt ?? null,
    ageSeconds: view.ageSeconds,
    lastMessageAt: record?.lastMessageAt ?? null,
    printer: strip(view.printer),
    lastKnown: strip(view.lastKnown),
  };
}
