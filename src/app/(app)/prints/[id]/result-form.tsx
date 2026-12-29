"use client";

import { startTransition, useActionState, useState } from "react";
import { isOutcome, OUTCOMES } from "@/lib/results/results";
import { saveResult, skipResult, type ActionState } from "./actions";
import { Choices } from "./choices";

const INITIAL: ActionState = { error: null, done: 0 };

export function ResultForm({
  printId,
  outcome,
  memo,
  manual,
}: {
  printId: number;
  outcome: string | null;
  memo: string;
  manual: boolean;
}) {
  const [state, action, pending] = useActionState(saveResult.bind(null, printId), INITIAL);
  const [skipState, skip, skipping] = useActionState(skipResult.bind(null, printId), INITIAL);
  const [choice, setChoice] = useState<string>(isOutcome(outcome) ? outcome : "");
  const [text, setText] = useState(memo);
  const [edited, setEdited] = useState(false);
  const error = state.error ?? skipState.error;

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      {/* action に渡すと完了後にフォームがリセットされ、ラジオボタンの表示が保存前へ戻る */}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setEdited(false);
          startTransition(() => action(data));
        }}
      >
        <h2 className="mb-2 font-bold">出来</h2>
        <Choices
          name="outcome"
          label="出来"
          options={Object.entries(OUTCOMES).map(([value, [label]]) => [value, label])}
          value={choice}
          onChange={(value) => {
            setChoice(value);
            setEdited(true);
          }}
        />
        <label className="mt-4 block font-bold">
          メモ
          <textarea
            name="memo"
            rows={3}
            maxLength={5000}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setEdited(true);
            }}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-normal"
          />
        </label>
        <button
          type="submit"
          disabled={pending}
          className="mt-3 h-11 w-full rounded-lg bg-slate-900 text-sm font-bold text-white disabled:opacity-50"
        >
          保存する
        </button>
      </form>
      <p role="status" className="mt-2 text-center text-sm">
        {state.done > 0 && !state.error && !pending && !edited && "保存しました"}
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {outcome === null && !manual && (
        <form action={skip} className="text-center">
          <button type="submit" disabled={skipping} className="py-2 text-xs text-slate-600 underline disabled:opacity-50">
            記録しない（未記入の一覧から外す）
          </button>
        </form>
      )}
    </section>
  );
}
