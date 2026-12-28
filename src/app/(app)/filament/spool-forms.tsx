"use client";

import { useState } from "react";
import { DEFAULT_NET_G, MATERIALS, MAX_MEMO_LENGTH, MAX_NOTE_LENGTH, type SpoolView } from "@/lib/filament/calc";
import { COLOR_PRESETS, formatGrams, gramsField, parseGramsInput } from "@/lib/filament/format";
import { INPUT, LABEL, PANEL, PRIMARY, SECONDARY } from "./ui";

/**
 * 追加と編集で共用する入力欄。下書きは文字列のまま持ち、保存するときに数値へ読む
 * （変更のたびに保存すると、途中の値が保存されて打ち直せなくなる）。
 */
export function SpoolForm({
  spool,
  busy,
  onSubmit,
  onCancel,
}: {
  spool: SpoolView | null;
  busy: boolean;
  onSubmit: (fields: Record<string, unknown>) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(spool?.name ?? "");
  const [material, setMaterial] = useState<string>(spool?.material ?? "PLA");
  const [color, setColor] = useState<string | null>(spool?.color ?? null);
  const [purchasedOn, setPurchasedOn] = useState(spool?.purchasedOn ?? "");
  const [netG, setNetG] = useState(String(spool?.netG ?? DEFAULT_NET_G));
  const [tareG, setTareG] = useState(spool?.tareG == null ? "" : String(spool.tareG));
  const [grossG, setGrossG] = useState("");
  const [memo, setMemo] = useState(spool?.memo ?? "");

  return (
    <form
      className={PANEL}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          name,
          material,
          color,
          purchasedOn: purchasedOn || null,
          // 空欄のまま送ると既定値に戻るので、そのまま送って断らせる
          netG: gramsField(netG) ?? "",
          tareG: gramsField(tareG),
          memo,
          ...(spool ? {} : { currentGrossG: gramsField(grossG) }),
        });
      }}
    >
      <label className={`${LABEL} col-span-2`}>
        名前
        <input className={INPUT} value={name} onChange={(e) => setName(e.target.value)} placeholder="例: PLA (ホワイト)" />
      </label>

      <fieldset className="col-span-2">
        <legend className={LABEL}>素材</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {MATERIALS.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={material === item}
              onClick={() => setMaterial(item)}
              className={`rounded-full border px-4 py-2 text-xs font-bold ${
                material === item ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white"
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="col-span-2">
        <legend className={LABEL}>色</legend>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {COLOR_PRESETS.map((preset) => (
            <button
              key={preset.color}
              type="button"
              aria-label={preset.name}
              aria-pressed={color === preset.color}
              onClick={() => setColor(preset.color)}
              className={`rounded-full border-2 p-1 ${color === preset.color ? "border-slate-900" : "border-transparent"}`}
            >
              <span className="block size-7 rounded-full border border-slate-300" style={{ background: preset.color }} />
            </button>
          ))}
          <label className="flex items-center gap-1 text-xs text-slate-600">
            <input
              type="color"
              value={(color ?? "#888888").toLowerCase()}
              onChange={(e) => setColor(e.target.value.toUpperCase())}
              className="size-9"
            />
            その他
          </label>
          {color && (
            <button type="button" onClick={() => setColor(null)} className="px-2 py-2 text-xs underline">
              色なし
            </button>
          )}
        </div>
      </fieldset>

      <label className={LABEL}>
        初期フィラメント量（g）
        <input className={INPUT} inputMode="decimal" value={netG} onChange={(e) => setNetG(e.target.value)} />
      </label>
      <label className={LABEL}>
        空スプールの重さ（g）
        <input className={INPUT} inputMode="decimal" value={tareG} onChange={(e) => setTareG(e.target.value)} />
      </label>
      <p className="col-span-2 text-xs text-slate-600">
        空スプールの重さが未入力だと計量はできず、使用量だけで管理します。
      </p>
      {!spool && (
        <label className={`${LABEL} col-span-2`}>
          いまの全体重量（使いかけのとき・g）
          <input
            className={INPUT}
            inputMode="decimal"
            value={grossG}
            onChange={(e) => setGrossG(e.target.value)}
            placeholder="スプールごと秤に載せた重さ"
          />
        </label>
      )}
      <label className={`${LABEL} col-span-2`}>
        購入日（任意）
        <input className={INPUT} type="date" value={purchasedOn} onChange={(e) => setPurchasedOn(e.target.value)} />
      </label>
      <label className={`${LABEL} col-span-2`}>
        メモ（任意）
        <textarea
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base"
          rows={3}
          maxLength={MAX_MEMO_LENGTH}
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          placeholder="印刷温度・乾燥条件・型番など"
        />
      </label>
      <div className="col-span-2 flex gap-2">
        <button type="button" className={SECONDARY} onClick={onCancel}>
          キャンセル
        </button>
        <button type="submit" className={PRIMARY} disabled={busy}>
          {busy ? "保存中..." : spool ? "変更を保存" : "スプールを追加"}
        </button>
      </div>
    </form>
  );
}

export function UsageForm({
  today,
  busy,
  onSubmit,
  onCancel,
}: {
  today: string;
  busy: boolean;
  onSubmit: (grams: number | string | null, date: string, note: string) => void;
  onCancel: () => void;
}) {
  const [grams, setGrams] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");

  return (
    <form
      className={PANEL}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(gramsField(grams), date, note);
      }}
    >
      <label className={LABEL}>
        使った量（g）
        <input className={INPUT} inputMode="decimal" value={grams} onChange={(e) => setGrams(e.target.value)} />
      </label>
      <label className={LABEL}>
        印刷した日
        <input className={INPUT} type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label className={`${LABEL} col-span-2`}>
        メモ（任意）
        <input
          className={INPUT}
          value={note}
          maxLength={MAX_NOTE_LENGTH}
          onChange={(e) => setNote(e.target.value)}
          placeholder="印刷したもの"
        />
      </label>
      <p className="col-span-2 text-xs text-slate-600">
        スライサーの「フィラメント使用量」に出る数字を入れます。間違えたときは、履歴の行を取り消して入れ直してください。
      </p>
      <div className="col-span-2 flex gap-2">
        <button type="button" className={SECONDARY} onClick={onCancel}>
          キャンセル
        </button>
        <button type="submit" className={PRIMARY} disabled={busy}>
          {busy ? "記録中..." : "記録する"}
        </button>
      </div>
    </form>
  );
}

export function WeighForm({
  spool,
  today,
  busy,
  onSubmit,
  onCancel,
  onEditSpool,
}: {
  spool: SpoolView;
  today: string;
  busy: boolean;
  onSubmit: (grossG: number | string | null, date: string) => void;
  onCancel: () => void;
  onEditSpool: () => void;
}) {
  const [gross, setGross] = useState("");
  const [date, setDate] = useState(today);

  if (spool.tareG === null) {
    return (
      <div className={PANEL}>
        <p className="col-span-2 text-sm">
          計量には空スプールの重さが必要です。先にスプールの設定へ入力してください。
        </p>
        <div className="col-span-2 flex gap-2">
          <button type="button" className={SECONDARY} onClick={onCancel}>
            閉じる
          </button>
          <button type="button" className={PRIMARY} onClick={onEditSpool}>
            設定を開く
          </button>
        </div>
      </div>
    );
  }

  const parsed = parseGramsInput(gross);
  return (
    <form
      className={PANEL}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(gramsField(gross), date);
      }}
    >
      <label className={LABEL}>
        全体重量（g）
        <input className={INPUT} inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} />
      </label>
      <label className={LABEL}>
        量った日
        <input className={INPUT} type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
      </label>
      <p className="col-span-2 text-xs text-slate-600">
        {parsed === null
          ? "スプールごと秤に載せた重さを入れます。以後はこの値が残量の基準になります。"
          : `空スプール ${spool.tareG}g を引くと、フィラメントの重さは ${formatGrams(Math.max(parsed - spool.tareG, 0))}g です。`}
      </p>
      <div className="col-span-2 flex gap-2">
        <button type="button" className={SECONDARY} onClick={onCancel}>
          キャンセル
        </button>
        <button type="submit" className={PRIMARY} disabled={busy}>
          {busy ? "記録中..." : "この重さで合わせる"}
        </button>
      </div>
    </form>
  );
}
