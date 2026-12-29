// 通知の受け取りと、押したときの移動だけを行う。画面のキャッシュは持たない（fetch は扱わない）。
// ログインの確認（src/proxy.ts）から除外してある。除外しないと、更新の確認にログイン画面が返る。

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// 届いたら必ず通知を出す。出さないことが続くと、iOSは購読を取り消す
self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    // 読めないときは既定の文面で出す
  }
  event.waitUntil(
    self.registration.showNotification(message.title || "sekiso", {
      body: message.body || "",
      icon: "/sekiso-icon-192.png",
      lang: "ja",
      tag: message.tag,
      data: { path: message.path || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.path || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const [client] = await self.clients.matchAll({ type: "window" });
      if (client) {
        try {
          const moved = await client.navigate(target);
          if (moved) return await moved.focus();
        } catch {
          // 移動できない画面だったときは、新しく開く
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
