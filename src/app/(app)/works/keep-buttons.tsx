"use client";

import { startTransition, useOptimistic, useState } from "react";
import { KEEPS, type Keep } from "@/lib/works/keep";
import { setKeep } from "./tidy/actions";

const ON: Record<Keep, string> = {
  keep: "bg-teal-700 font-bold text-white",
  shelved: "bg-slate-600 font-bold text-white",
  discard: "bg-red-700 font-bold text-white",
};

/** 使う・しまう・消すの選択。選んでいるものをもう一度押すと未整理に戻る */
export function KeepButtons({
  workId,
  name,
  keep,
  onChange,
}: {
  workId: number;
  name: string;
  keep: Keep | null;
  onChange?: () => void;
}) {
  const [shown, setShown] = useOptimistic(keep);
  const [error, setError] = useState<string | null>(null);
  const choose = (value: Keep) => {
    const next = shown === value ? null : value;
    onChange?.();
    startTransition(async () => {
      setShown(next);
      // 通信が切れたときは例外になる。画面ごとエラー表示にせず、ここで知らせる
      const message = await setKeep(workId, next).catch(() => "保存できませんでした。もう一度押してください");
      startTransition(() => setError(message));
    });
  };
  return (
    <div className="w-full sm:w-auto">
      <div
        role="group"
        aria-label={`「${name}」の仕分け`}
        className="grid grid-cols-3 divide-x divide-slate-300 overflow-hidden rounded-lg border border-slate-300 bg-white text-sm sm:w-64"
      >
        {KEEPS.map(([value, text]) => (
          <button
            key={value}
            type="button"
            aria-pressed={shown === value}
            onClick={() => choose(value)}
            className={`min-h-11 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-current ${shown === value ? ON[value] : ""}`}
          >
            {text}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}
