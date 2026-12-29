import { prisma } from "@/lib/db";
import { loadVapidKeys } from "./keys.ts";
import { createPushService } from "./notices.ts";
import { sendPush } from "./send.ts";

const vapidKeys = () => loadVapidKeys(process.env.VAPID_PRIVATE_KEY);

/** ブラウザの購読に渡す公開鍵。鍵が無ければ null（通知を使えない） */
export const pushPublicKey = () => vapidKeys()?.publicKey ?? null;

export const pushService = createPushService(prisma, async (target, payload) => {
  const keys = vapidKeys();
  return keys ? sendPush(target, payload, keys) : "failed";
});

/** たまっている印刷の通知を送る。失敗しても、呼び出し元の処理には影響させない */
export async function deliverNotices(): Promise<void> {
  if (!vapidKeys()) return;
  try {
    await pushService.deliver();
  } catch (error) {
    console.error("[push] 通知を送れませんでした", error);
  }
}
