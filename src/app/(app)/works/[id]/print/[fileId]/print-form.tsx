"use client";

import { startTransition, useActionState, useState } from "react";
import { startPrint } from "../../../../printer/actions";

export function PrintForm({ fileId, md5, blocker }: { fileId: number; md5: string; blocker: string | null }) {
  const [error, action, pending] = useActionState(startPrint.bind(null, fileId), null);
  const [empty, setEmpty] = useState(false);

  // form の action に渡すと完了後にリセットされ、チェックの表示と state がずれる
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
      className="space-y-3"
    >
      <input type="hidden" name="md5" value={md5} />
      <label className="flex items-center gap-3 rounded-lg border-2 border-slate-900 bg-white p-4 font-bold">
        <input
          type="checkbox"
          name="plateEmpty"
          className="size-6"
          checked={empty}
          onChange={(event) => setEmpty(event.target.checked)}
        />
        プレートは空です
      </label>
      {(error ?? blocker) && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {error ?? blocker}
        </p>
      )}
      <button
        type="submit"
        disabled={!empty || pending || blocker !== null}
        className="h-12 w-full rounded-lg bg-slate-900 font-bold text-white disabled:opacity-40"
      >
        {pending ? "指示を出しています…" : "印刷を始める"}
      </button>
      <p className="text-xs text-slate-600">指示は2分で期限切れになり、自動では送り直しません。</p>
    </form>
  );
}
