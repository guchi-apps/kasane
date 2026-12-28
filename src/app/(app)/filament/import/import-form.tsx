"use client";

import { useState, useTransition } from "react";
import { formatExactGrams } from "@/lib/filament/format";
import { importFilament, type ImportResult } from "../actions";
import { PRIMARY, SECONDARY } from "../ui";

const AREA = "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs";

export function ImportForm() {
  const [data, setData] = useState("");
  const [kurashio, setKurashio] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, startTransition] = useTransition();

  const send = (commit: boolean) =>
    startTransition(async () => {
      try {
        setResult(await importFilament(data, kurashio, commit));
      } catch {
        setResult({ error: "通信できませんでした" });
      }
    });

  const changed = (set: (value: string) => void) => (value: string) => {
    set(value);
    // 入力を直したら、確認し直すまで取り込ませない
    setResult(null);
  };

  return (
    <div className="mt-4 flex flex-col gap-4">
      <Source label="取り込むデータ（filament_spools のJSON）" value={data} onChange={changed(setData)} />
      <Source
        label="照合用: クラシオの GET /api/filament の応答（任意）"
        value={kurashio}
        onChange={changed(setKurashio)}
      />
      <div className="flex gap-2">
        <button type="button" className={SECONDARY} disabled={busy || !data.trim()} onClick={() => send(false)}>
          内容を確認
        </button>
        <button
          type="button"
          className={PRIMARY}
          disabled={busy || !result || result.error !== null || result.imported}
          onClick={() => send(true)}
        >
          取り込む
        </button>
      </div>
      {result && <Result result={result} />}
    </div>
  );
}

function Source({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div>
      <label className="block text-sm font-semibold">
        {label}
        <textarea className={AREA} rows={5} value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
      <input
        type="file"
        aria-label={`${label}をファイルから読む`}
        accept=".json,application/json,text/plain"
        className="mt-1 w-full text-xs"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (file) onChange(await file.text());
        }}
      />
    </div>
  );
}

function Result({ result }: { result: ImportResult }) {
  if (result.error !== null) {
    return (
      <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
        {result.error}
      </p>
    );
  }
  const compared = result.rows.some((row) => row.match !== null);
  const mismatched = result.rows.filter((row) => row.match === false).length;
  const grams = (value: number | null, percent: number | null) =>
    value === null ? "なし" : `${formatExactGrams(value)} g（${percent}%）`;

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
      <h2 className="font-semibold">
        {result.imported ? "取り込みました" : "取り込む内容"}（{result.rows.filter((row) => row.remainingG !== null).length}本）
      </h2>
      {compared && (
        <p className={mismatched ? "mt-1 font-bold text-red-700" : "mt-1 text-emerald-700"}>
          {mismatched ? `クラシオと一致しないスプールが${mismatched}本あります` : "全スプールがクラシオと一致しました"}
        </p>
      )}
      {result.skipped > 0 && <p className="mt-1 text-amber-700">読めない記録を{result.skipped}件とばしました。</p>}
      <ul className="mt-2 divide-y divide-slate-100 tabular-nums">
        {result.rows.map((row) => (
          <li key={row.id} className="py-2">
            <p className="font-bold break-words">{row.name}</p>
            <p>残量 {grams(row.remainingG, row.percent)}</p>
            {row.match !== null && (
              <p className={row.match ? "text-slate-600" : "text-red-700"}>
                クラシオ {grams(row.expectedG, row.expectedPercent)} {row.match ? "一致" : "不一致"}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
