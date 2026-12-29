"use client";

import { useEffect, useState, useTransition } from "react";
import { isNativeAppRequest } from "@/lib/auth-native";
import { matchesPublicKey } from "@/lib/push/device";
import { sendTestNotice } from "./actions";
import { NativePushSettings } from "./native-push-settings";
import { BUTTON, PRIMARY } from "./push-buttons";

type Device = "checking" | "unsupported" | "needs_install" | "native_app" | "unconfigured" | "off" | "on";

async function detect(publicKey: string | null): Promise<Device> {
  // iOSアプリ（WKWebView）にはWeb Pushが無く、APNsで受け取る
  if (isNativeAppRequest(navigator.userAgent)) return "native_app";
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) {
    // iPhone・iPadのSafariは、ホーム画面に追加したアプリにだけ通知の機能を出す
    const ios = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    return ios ? "needs_install" : "unsupported";
  }
  if (!publicKey) return "unconfigured";
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription || Notification.permission !== "granted") return "off";
  // 前の鍵の購読には届かないので、登録し直せるように「オフ」とする
  return matchesPublicKey(subscription.options.applicationServerKey, publicKey) ? "on" : "off";
}

const send = (method: "POST" | "DELETE", body: unknown) =>
  fetch("/api/push", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export function PushSettings({ publicKey, apns }: { publicKey: string | null; apns: boolean }) {
  const [device, setDevice] = useState<Device>("checking");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let active = true;
    detect(publicKey)
      .catch(() => "unsupported" as const)
      .then((value) => active && setDevice(value));
    return () => {
      active = false;
    };
  }, [publicKey]);

  const run = (task: () => Promise<string | null>) =>
    start(async () => {
      setMessage(null);
      setMessage(await task().catch(() => "設定できませんでした。もう一度試してください"));
    });

  const enable = () =>
    run(async () => {
      if ((await Notification.requestPermission()) !== "granted") {
        return "通知が許可されていません。端末の設定でsekisoの通知を許可してください";
      }
      await navigator.serviceWorker.register("/sw.js");
      const registration = await navigator.serviceWorker.ready;
      // 前の鍵で作った購読が残っていると作り直せないので、先に外す
      const old = await registration.pushManager.getSubscription();
      if (old) {
        if (!(await send("DELETE", { endpoint: old.endpoint })).ok) return "この端末を登録できませんでした";
        await old.unsubscribe();
      }
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: publicKey,
      });
      if (!(await send("POST", subscription.toJSON())).ok) {
        await subscription.unsubscribe();
        return "この端末を登録できませんでした";
      }
      setDevice("on");
      return "この端末で通知を受け取ります";
    });

  const disable = () =>
    run(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        if (!(await send("DELETE", { endpoint: subscription.endpoint })).ok) return "解除できませんでした";
        await subscription.unsubscribe();
      }
      setDevice("off");
      return "この端末では通知を受け取りません";
    });

  if (device === "native_app") return <NativePushSettings configured={apns} />;

  return (
    <>
      {device === "needs_install" && (
        <p className="mt-3 text-sm">
          iPhone・iPadでは、共有メニューの「ホーム画面に追加」でsekisoを追加し、そこから開くと設定できます。
        </p>
      )}
      {device === "unconfigured" && <p className="mt-3 text-sm">通知の鍵が設定されていません。</p>}
      {device === "unsupported" && <p className="mt-3 text-sm">このブラウザは通知に対応していません。</p>}
      {(device === "on" || device === "off") && (
        <div className="mt-3 flex flex-wrap gap-2">
          {device === "off" ? (
            <button type="button" className={PRIMARY} disabled={pending} onClick={enable}>
              この端末で受け取る
            </button>
          ) : (
            <>
              <button type="button" className={BUTTON} disabled={pending} onClick={() => run(sendTestNotice)}>
                試しに送る
              </button>
              <button type="button" className={BUTTON} disabled={pending} onClick={disable}>
                この端末では受け取らない
              </button>
            </>
          )}
        </div>
      )}
      <p role="status" className="mt-2 text-sm">
        {message}
      </p>
    </>
  );
}
