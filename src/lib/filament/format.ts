/**
 * 画面の言葉づかいと並べ替え。残量や割合はここで計算し直さない（`calc.ts` の結果を見せるだけ）。
 */
import type { Level, SpoolView } from "./calc.ts";

export const COLOR_PRESETS = [
  { name: "ホワイト", color: "#F4F4F2" },
  { name: "ブラック", color: "#2B2B2B" },
  { name: "グレー", color: "#8C8F94" },
  { name: "レッド", color: "#D64545" },
  { name: "オレンジ", color: "#E8892B" },
  { name: "イエロー", color: "#E6C229" },
  { name: "グリーン", color: "#3C9D5D" },
  { name: "ブルー", color: "#3B6FD4" },
];

/** グラム数は整数で見せる */
export const formatGrams = (value: number) => String(Math.round(value));

/** 使用量などはスライサーが出す小数を残す */
export const formatExactGrams = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

/** "9/18"。年が今年と違えば "2025/9/18" */
export function formatDate(date: string, today: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const short = `${month}/${day}`;
  return today.startsWith(`${year}-`) ? short : `${year}/${short}`;
}

export function levelHint(level: Level): string | null {
  if (level === "empty") return "空";
  return level === "low" ? "残りわずか" : null;
}

/** 入力欄の文字列を読む。全角数字・末尾の「g」・カンマを許す。空欄と数値でないものは null */
export function parseGramsInput(text: string): number | null {
  const normalized = text.normalize("NFKC").replace(/[,\s]/g, "").replace(/g$/i, "");
  if (normalized === "") return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/** 入力欄の値。空欄は null、読めない文字列はそのまま送ってサーバーに断らせる */
export function gramsField(text: string): number | string | null {
  if (text.trim() === "") return null;
  return parseGramsInput(text) ?? text;
}

export type CalcRow = { label: string; value: string; total?: boolean };

/** 残量の内訳 */
export function calcRows(spool: SpoolView, today: string): CalcRow[] {
  const rows: CalcRow[] = [];
  const base = spool.base;
  if (base.kind === "weighing") {
    rows.push({
      label: `最後の計量（${formatDate(base.date, today)}）全体`,
      value: `${formatExactGrams(base.grossG)} g`,
    });
    rows.push({ label: "− 空スプール", value: `${formatExactGrams(spool.tareG ?? 0)} g` });
    rows.push({ label: "計量時の残量", value: `${formatExactGrams(base.netG)} g` });
  } else {
    rows.push({ label: "初期フィラメント量", value: `${formatExactGrams(base.netG)} g` });
  }
  if (spool.usedSinceCount > 0) {
    rows.push({
      label: `− ${base.kind === "weighing" ? "その後" : "これまで"}の使用（${spool.usedSinceCount}回）`,
      value: `${formatExactGrams(spool.usedSinceG)} g`,
    });
  }
  rows.push({ label: "いまの残量", value: `${formatGrams(spool.remainingG)} g`, total: true });
  return rows;
}

export type HistoryRow = {
  key: string;
  kind: "usage" | "weighing";
  id: string;
  date: string;
  recordedAt: string;
  label: string;
  value: string;
  /** 計量に含まれていて残量から引いていない使用量 */
  settled: boolean;
  badge: string | null;
};

/** 使用量と計量を1本の履歴へ。日付の新しい順で、同じ日は登録の新しい順 */
export function historyRows(spool: SpoolView): HistoryRow[] {
  const rows: HistoryRow[] = [
    ...spool.usages.map<HistoryRow>((usage) => ({
      key: `u:${usage.id}`,
      kind: "usage",
      id: usage.id,
      date: usage.date,
      recordedAt: usage.recordedAt,
      label: usage.note || "使用",
      value: `−${formatExactGrams(usage.grams)} g`,
      settled: !usage.counted,
      badge: usage.source === "auto" ? "自動" : usage.source === "auto_estimate" ? "自動・概算" : null,
    })),
    ...spool.weighings.map<HistoryRow>((weighing) => ({
      key: `w:${weighing.id}`,
      kind: "weighing",
      id: weighing.id,
      date: weighing.date,
      recordedAt: weighing.recordedAt,
      label: `計量（全体 ${formatExactGrams(weighing.grossG)} g）`,
      value: weighing.netG === null ? "" : `${formatGrams(weighing.netG)} g`,
      settled: false,
      badge: null,
    })),
  ];
  return rows.sort((a, b) =>
    a.date === b.date ? b.recordedAt.localeCompare(a.recordedAt) : b.date.localeCompare(a.date),
  );
}
