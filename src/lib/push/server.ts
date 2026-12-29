import { prisma } from "@/lib/db";
import { isApnsEndpoint, loadApnsKeys, sendApns } from "./apns.ts";
import { loadVapidKeys } from "./keys.ts";
import { createPushService } from "./notices.ts";
import { sendPush } from "./send.ts";

const vapidKeys = () => loadVapidKeys(process.env.VAPID_PRIVATE_KEY);
const apnsKeys = () => loadApnsKeys(process.env);

/** ブラウザの購読に渡す公開鍵。鍵が無ければ null（通知を使えない） */
export const pushPublicKey = () => vapidKeys()?.publicKey ?? null;

/** iOSアプリへ通知を送れるか */
export const apnsConfigured = () => apnsKeys() !== null;

export const pushService = createPushService(prisma, async (target, message) => {
  if (isApnsEndpoint(target.endpoint)) {
    const keys = apnsKeys();
    return keys ? sendApns(target, message, keys) : "failed";
  }
  const keys = vapidKeys();
  return keys ? sendPush(target, message, keys) : "failed";
});

/** たまっている印刷の通知を送る。失敗しても、呼び出し元の処理には影響させない */
export async function deliverNotices(): Promise<void> {
  if (!vapidKeys() && !apnsConfigured()) return;
  try {
    await pushService.deliver();
  } catch (error) {
    console.error("[push] 通知を送れませんでした", error);
  }
}
