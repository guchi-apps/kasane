// iOSアプリの中で動く画面から、アプリ（`ios/Sekiso/PushNotifications.swift`）の通知の機能を呼ぶ。

/** `enabled` はこの端末で受け取る設定。`token` は許可されていて端末トークンが取れたときだけ入る */
export type NativePushStatus = {
  permission: "notDetermined" | "denied" | "authorized";
  enabled: boolean;
  token: string | null;
  sandbox: boolean;
};
type Handler = { postMessage(action: "status" | "enable" | "disable"): Promise<NativePushStatus> };

/** 通知に対応したアプリの中でだけ返る。対応する前の版のアプリでは undefined */
export const nativePush = (): Handler | undefined =>
  (window as { webkit?: { messageHandlers?: { push?: Handler } } }).webkit?.messageHandlers?.push;

/** この端末をサーバーへ登録・解除する。できたら true */
export async function sendDevice(method: "POST" | "DELETE", { token, sandbox }: NativePushStatus): Promise<boolean> {
  const response = await fetch("/api/push/apns", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token, sandbox }),
  });
  return response.ok;
}
