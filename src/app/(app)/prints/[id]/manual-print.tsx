"use client";

import { useActionState, useState, useTransition } from "react";
import { deleteManualPrint, updatePrintDate, type ActionState } from "./actions";

const INITIAL: ActionState = { error: null, done: 0 };

/** 手で登録した記録の印刷日の変更と削除 */
export function ManualPrint({ printId, date, today }: { printId: number; date: string; today: string }) {
  const [state, action, pending] = useActionState(updatePrintDate.bind(null, printId), INITIAL);
  const [value, setValue] = useState(date);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removing, start] = useTransition();
  const error = state.error ?? removeError;

  const remove = () => {
    if (!window.confirm("この印刷の記録を削除します。写真とはめ合いの結果も消えます。元に戻せません。")) return;
    start(async () => setRemoveError((await deleteManualPrint(printId, INITIAL)).error));
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <form action={action}>
        <label className="block font-bold">
          印刷日
          <input
            type="date"
            name="date"
            required
            min="2000-01-01"
            max={today}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            className="mt-1 block h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base font-normal"
          />
        </label>
        <button
          type="submit"
          disabled={pending || value === date}
          className="mt-3 h-11 w-full rounded-lg border border-slate-300 bg-white text-sm font-bold disabled:opacity-50"
        >
          日付を変更する
        </button>
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="text-center">
        <button type="button" disabled={removing} onClick={remove} className="mt-2 py-2 text-xs text-red-700 underline disabled:opacity-50">
          この記録を削除する
        </button>
      </div>
    </section>
  );
}
