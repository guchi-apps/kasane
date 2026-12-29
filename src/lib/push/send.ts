import { encryptPayload, type PushKeys } from "./encrypt.ts";
import { buildVapidAuthorization, type VapidSigningKeys } from "./vapid.ts";

export type PushTarget = PushKeys & { endpoint: string };
export type PushMessage = { title: string; body: string; path: string; tag: string };
/** gone は購読の失効（登録を消す）。unknown は応答が無く、届いたかどうか分からない（送り直さない） */
export type PushResult = "sent" | "gone" | "failed" | "unknown";

/** 端末へ届けられないあいだ、送信先に預かってもらう時間。長い夜間の印刷でも朝に届くようにする */
export const TTL_SECONDS = 12 * 60 * 60;

/** 1台へ送る。送信先のURLは端末を特定できるので、ログにはホスト名だけを出す。 */
export async function sendPush(target: PushTarget, message: PushMessage, keys: VapidSigningKeys): Promise<PushResult> {
  try {
    const response = await fetch(target.endpoint, {
      method: "POST",
      headers: {
        Authorization: buildVapidAuthorization(target.endpoint, keys),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(TTL_SECONDS),
        Urgency: "high",
      },
      body: new Uint8Array(encryptPayload(JSON.stringify(message), target)),
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    await response.body?.cancel();
    if (response.ok) return "sent";
    if (response.status === 404 || response.status === 410) return "gone";
    console.error(`[push] 送信を断られました (${new URL(target.endpoint).hostname}: ${response.status})`);
  } catch (error) {
    console.error(`[push] 送信に失敗しました (${error instanceof Error ? error.name : "unknown"})`);
    if (error instanceof Error && error.name === "TimeoutError") return "unknown";
  }
  return "failed";
}
