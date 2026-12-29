"use client";

import { startTransition, useActionState, useState } from "react";
import { MAX_COPIES, type SliceOptions } from "@/lib/slice/slice";
import { requestSlice } from "./actions";

type Props = {
  workId: number;
  fileId: number;
  initial: SliceOptions;
  again: boolean;
  disabled: boolean;
};

export function SliceForm({ workId, fileId, initial, again, disabled }: Props) {
  const [error, action, pending] = useActionState(requestSlice.bind(null, workId, fileId), null);
  const [support, setSupport] = useState(initial.support);
  const [orient, setOrient] = useState(initial.orient);
  const [copies, setCopies] = useState(String(initial.copies));

  // form の action に渡すと完了後にリセットされ、チェックの表示と state がずれる
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
      className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 text-sm"
    >
      <label className="flex items-center gap-3 py-1">
        <input
          type="checkbox"
          name="support"
          className="size-5"
          checked={support}
          onChange={(event) => setSupport(event.target.checked)}
        />
        サポートを付ける
      </label>
      <label className="flex items-center gap-3 py-1">
        <input
          type="checkbox"
          name="orient"
          className="size-5"
          checked={orient}
          onChange={(event) => setOrient(event.target.checked)}
        />
        向きを自動で調整する
      </label>
      <label className="flex items-center gap-3">
        個数
        <input
          type="number"
          name="copies"
          min={1}
          max={MAX_COPIES}
          inputMode="numeric"
          required
          value={copies}
          onChange={(event) => setCopies(event.target.value)}
          className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base"
        />
      </label>
      <p className="text-xs text-slate-600">
        0.20mm標準・0.4mmノズル・テクスチャードPEIプレート。素材は使用中のスプールに合わせます。
      </p>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-800">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={disabled || pending}
        className="h-12 w-full rounded-lg bg-slate-900 font-bold text-white disabled:opacity-40"
      >
        {pending ? "依頼しています…" : disabled ? "スライスしている最中です" : again ? "もう一度スライスする" : "スライスする"}
      </button>
    </form>
  );
}
