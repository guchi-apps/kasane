"use client";

import { useFormStatus } from "react-dom";

export function ImportButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={disabled || pending}
      className="rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-50"
    >
      {pending ? "取り込み中…" : "今すぐ取り込む"}
    </button>
  );
}
