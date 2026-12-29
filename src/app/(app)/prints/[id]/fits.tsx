"use client";

import { startTransition, useActionState, useState } from "react";
import { formatMm, VERDICTS } from "@/lib/results/results";
import { INPUT, LABEL } from "../../filament/ui";
import { VerdictTag } from "../../fits/verdict-tag";
import { addFit, deleteFit, type ActionState } from "./actions";
import { Choices } from "./choices";

export type FitRow = { id: number; partner: string; designMm: number; clearanceMm: number; verdict: string };

const INITIAL: ActionState = { error: null, done: 0 };
const EMPTY = { partner: "", designMm: "", clearanceMm: "", verdict: "" };

function DeleteButton({ fit }: { fit: FitRow }) {
  const [state, action, pending] = useActionState(deleteFit.bind(null, fit.id), INITIAL);
  return (
    <form action={action}>
      <button
        type="submit"
        disabled={pending}
        aria-label={`${fit.partner} 隙間${formatMm(fit.clearanceMm)}mm の結果を削除`}
        className="px-1 py-3 text-xs text-slate-600 underline disabled:opacity-50"
      >
        削除
      </button>
      {state.error && <span role="alert" className="text-xs text-red-700">{state.error}</span>}
    </form>
  );
}

export function Fits({ printId, fits, partners }: { printId: number; fits: FitRow[]; partners: string[] }) {
  const [values, setValues] = useState(EMPTY);
  const [state, action, pending] = useActionState(async (previous: ActionState, form: FormData) => {
    const next = await addFit(printId, previous, form);
    // 同じ相手で寸法を変えて続けて記録することが多いので、相手は残す
    if (!next.error) setValues((current) => ({ ...EMPTY, partner: current.partner }));
    return next;
  }, INITIAL);
  const field = (key: "partner" | "designMm" | "clearanceMm") => ({
    name: key,
    value: values[key],
    required: true,
    className: INPUT,
    onChange: (event: { target: { value: string } }) => setValues({ ...values, [key]: event.target.value }),
  });

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="font-bold">はめ合い</h2>
      {fits.length > 0 && (
        <ul className="mt-1 divide-y divide-slate-100">
          {fits.map((fit) => (
            <li key={fit.id} className="flex items-center gap-2 py-1">
              <div className="min-w-0 flex-1">
                <b className="text-sm break-words">{fit.partner}</b>
                <p className="text-xs text-slate-600 tabular-nums">
                  設計 {formatMm(fit.designMm)} mm・片側の隙間 {formatMm(fit.clearanceMm)} mm
                </p>
              </div>
              <VerdictTag verdict={fit.verdict} />
              <DeleteButton fit={fit} />
            </li>
          ))}
        </ul>
      )}
      {/* action に渡すと完了後にフォームがリセットされ、追加に失敗したとき判定の表示が外れる */}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          startTransition(() => action(data));
        }}
        className="mt-2 space-y-3 rounded-lg bg-slate-100 p-3"
      >
        <label className="block">
          <span className={LABEL}>相手</span>
          <input {...field("partner")} list="fit-partners" maxLength={60} placeholder="φ8 マグネット" autoComplete="off" />
          <datalist id="fit-partners">
            {partners.map((partner) => (
              <option key={partner} value={partner} />
            ))}
          </datalist>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className={LABEL}>設計寸法 (mm)</span>
            <input {...field("designMm")} inputMode="decimal" autoComplete="off" />
          </label>
          <label className="block">
            <span className={LABEL}>片側の隙間 (mm)</span>
            <input {...field("clearanceMm")} inputMode="decimal" autoComplete="off" />
          </label>
        </div>
        <Choices
          name="verdict"
          label="判定"
          options={Object.entries(VERDICTS).map(([value, [label]]) => [value, label])}
          value={values.verdict}
          onChange={(verdict) => setValues({ ...values, verdict })}
        />
        {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
        <button
          type="submit"
          disabled={pending}
          className="h-11 w-full rounded-lg border border-slate-300 bg-white text-sm font-bold disabled:opacity-50"
        >
          追加する
        </button>
      </form>
    </section>
  );
}
