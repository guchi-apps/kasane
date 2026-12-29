"use client";

import { useState, useTransition } from "react";
import { STOP_UNREACHABLE_NOTE } from "@/lib/printer/command";
import { cancelPrintCommand, dismissPrintCommand, stopPrint } from "./actions";

const BUTTON = "h-11 w-full rounded-lg border border-slate-300 bg-white text-sm disabled:opacity-50";
const DANGER = "rounded-lg border-2 border-red-700 bg-white text-sm font-bold text-red-700 disabled:opacity-50";

function useCommand() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (task: () => Promise<string | null>) =>
    start(async () => {
      // 通信の失敗は投げられる。画面を落とさず、その場で知らせる
      setError(await task().catch(() => "通信できませんでした。もう一度試してください"));
    });
  const message = error && (
    <p role="alert" className="mt-2 text-sm text-red-700">
      {error}
    </p>
  );
  return { pending, run, message };
}

export function CommandButton({ id, action }: { id: number; action: "cancel" | "close" | "confirm" }) {
  const { pending, run, message } = useCommand();
  return (
    <>
      <button
        type="button"
        className={`${BUTTON} mt-3`}
        disabled={pending}
        onClick={() => run(() => (action === "cancel" ? cancelPrintCommand(id) : dismissPrintCommand(id)))}
      >
        {action === "cancel" ? "取り消す" : action === "confirm" ? "確認した" : "閉じる"}
      </button>
      {message}
    </>
  );
}

/** 停止は確認を1回はさむ */
export function StopButton({
  name,
  printKey,
  unreachable,
}: {
  name: string;
  printKey: string | null;
  /** DeskMiniが指示を受け取っていない。押せるままにして、本体での操作を案内する */
  unreachable: boolean;
}) {
  // 画面は自動で新しくなるので、確認を出したときの印刷を覚えておく。途中で次の印刷に変わっても、それは止めない
  const [asking, setAsking] = useState<{ name: string; printKey: string | null } | null>(null);
  const { pending, run, message } = useCommand();
  return (
    <div className="mt-3">
      {unreachable && (
        <p role="alert" className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {STOP_UNREACHABLE_NOTE}
        </p>
      )}
      {asking ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3">
          <p className="text-sm break-words">
            印刷中の{asking.name ? `「${asking.name}」` : "造形"}を止めます。途中から再開はできません。
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              className={`${DANGER} h-11`}
              disabled={pending}
              onClick={() => {
                setAsking(null);
                run(() => stopPrint(asking.printKey));
              }}
            >
              止める
            </button>
            <button type="button" className={BUTTON} onClick={() => setAsking(null)}>
              やめる
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className={`${DANGER} h-11 w-full`}
          disabled={pending}
          onClick={() => setAsking({ name, printKey })}
        >
          印刷を止める
        </button>
      )}
      {message}
    </div>
  );
}
