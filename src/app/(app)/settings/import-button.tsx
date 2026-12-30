"use client";

import { useFormStatus } from "react-dom";

export function ImportButton({ disabled, label = "今すぐ取り込む" }: { disabled: boolean; label?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={disabled || pending}
      className="shrink-0 rounded-lg btn-soft px-4 py-2 text-sm font-bold disabled:opacity-50"
    >
      {pending ? "取り込み中…" : label}
    </button>
  );
}
