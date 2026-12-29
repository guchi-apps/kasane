"use client";

import { useEffect, useState, useTransition } from "react";
import { nativePush, sendDevice } from "@/lib/push/native";
import { sendTestNotice } from "./actions";
import { BUTTON, PRIMARY } from "./push-buttons";

const DENIED = "通知が許可されていません。iPhone・iPadの「設定」でsekisoの通知を許可してください";
const FAILED = "設定できませんでした。もう一度試してください";

/** iOSアプリの中での、通知の登録（`push-settings.tsx` から出す） */
export function NativePushSettings({ configured }: { configured: boolean }) {
  const [on, setOn] = useState<boolean | "checking" | "outdated">("checking");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let active = true;
    const push = nativePush();
    const read = push
      ? push.postMessage("status").then((status) => status.enabled && status.permission === "authorized")
      : Promise.resolve("outdated" as const);
    read.catch(() => false).then((value) => active && setOn(value));
    return () => {
      active = false;
    };
  }, []);

  const run = (task: () => Promise<string | null>) =>
    start(async () => {
      setMessage(null);
      setMessage(await task().catch(() => FAILED));
    });

  const enable = () =>
    run(async () => {
      const push = nativePush()!;
      const status = await push.postMessage("enable");
      if (status.permission !== "authorized") return DENIED;
      if (!status.token || !(await sendDevice("POST", status).catch(() => false))) {
        await push.postMessage("disable");
        return "この端末を登録できませんでした";
      }
      setOn(true);
      return "この端末で通知を受け取ります";
    });

  const disable = () =>
    run(async () => {
      const push = nativePush()!;
      const status = await push.postMessage("status");
      // トークンが無いとサーバーの登録を消せないので、解除できたことにしない
      if (!status.token || !(await sendDevice("DELETE", status).catch(() => false))) {
        return "解除できませんでした。通信できる状態で、もう一度試してください";
      }
      await push.postMessage("disable");
      setOn(false);
      return "この端末では通知を受け取りません";
    });

  if (on === "checking") return null;
  if (on === "outdated") return <p className="mt-3 text-sm">通知を受け取るには、TestFlightでアプリを更新してください。</p>;
  if (!configured) return <p className="mt-3 text-sm">通知の鍵が設定されていません。</p>;
  return (
    <>
      <div className="mt-3 flex flex-wrap gap-2">
        {on ? (
          <>
            <button type="button" className={BUTTON} disabled={pending} onClick={() => run(sendTestNotice)}>
              試しに送る
            </button>
            <button type="button" className={BUTTON} disabled={pending} onClick={disable}>
              この端末では受け取らない
            </button>
          </>
        ) : (
          <button type="button" className={PRIMARY} disabled={pending} onClick={enable}>
            この端末で受け取る
          </button>
        )}
      </div>
      <p role="status" className="mt-2 text-sm">
        {message}
      </p>
    </>
  );
}
