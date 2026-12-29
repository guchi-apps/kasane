"use client";

import { useEffect } from "react";
import { nativePush, sendDevice } from "@/lib/push/native";

/**
 * iOSアプリを開くたびに、受け取る設定の端末を登録し直す。端末トークンはアプリの入れ直しや復元で変わり、
 * サーバー側の登録も失効で消えるため。
 */
export function NativePushSync() {
  useEffect(() => {
    void (async () => {
      const status = await nativePush()?.postMessage("status");
      if (status?.enabled && status.token) await sendDevice("POST", status);
    })().catch(() => {});
  }, []);
  return null;
}
