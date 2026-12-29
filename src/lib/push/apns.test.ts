import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { createServer, type Http2Server } from "node:http2";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { isApnsEndpoint, loadApnsKeys, parseApnsDevice, providerToken, sendApns } from "./apns.ts";

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const env = {
  APNS_KEY_ID: "ABCDE12345",
  APNS_TEAM_ID: "FGHIJ67890",
  APNS_KEY_P8: Buffer.from(privateKey.export({ type: "pkcs8", format: "pem" })).toString("base64"),
};
const keys = loadApnsKeys(env)!;
const token = "ab".repeat(32);
const target = parseApnsDevice({ token, sandbox: false })!;
const message = { title: "印刷が終わりました", body: "benchy", path: "/prints/1", tag: `job:${"長い名前".repeat(20)}:end` };

/** 手元のHTTP/2サーバーをAPNsの代わりにする。`reply` が null なら応答しない */
async function apns(t: TestContext, reply: { status: number; reason?: string } | null) {
  const received: { headers: Record<string, unknown>; body: string }[] = [];
  const server: Http2Server = createServer();
  const sessions = new Set<{ destroy(): void }>();
  server.on("session", (session) => sessions.add(session));
  server.on("stream", (stream, headers) => {
    let body = "";
    stream.on("error", () => {});
    stream.on("data", (chunk) => (body += chunk));
    stream.on("end", () => {
      received.push({ headers, body });
      if (!reply) return;
      stream.respond({ ":status": reply.status });
      stream.end(reply.reason ? JSON.stringify({ reason: reply.reason }) : undefined);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    sessions.forEach((session) => session.destroy());
    server.close();
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { received, send: () => sendApns(target, message, keys, { origin, timeoutMs: 300 }) };
}

test("鍵は3つ揃って読めるときだけ使う", () => {
  assert.equal(loadApnsKeys({ ...env, APNS_TEAM_ID: "" }), null);
  assert.equal(loadApnsKeys({ ...env, APNS_KEY_P8: "x" }), null);
});

test("端末トークンを確かめ、環境ごとの送信先にする", () => {
  assert.equal(target.endpoint, `https://api.push.apple.com/3/device/${token}`);
  const sandbox = parseApnsDevice({ token, sandbox: true })!;
  assert.equal(sandbox.endpoint, `https://api.sandbox.push.apple.com/3/device/${token}`);
  assert.ok(isApnsEndpoint(target.endpoint) && isApnsEndpoint(sandbox.endpoint));
  assert.equal(isApnsEndpoint("https://web.push.apple.com/abc"), false);
  for (const bad of [null, { token }, { token: `${token}/../x`, sandbox: true }, { token: "ab", sandbox: true }]) {
    assert.equal(parseApnsDevice(bad), null);
  }
});

test("署名は検証でき、50分までは使い回す", () => {
  const now = new Date("2030-01-01T00:00:00Z");
  const jwt = providerToken(keys, now);
  const [header, claims, signature] = jwt.split(".");
  const key = { key: createPublicKey(privateKey), dsaEncoding: "ieee-p1363" } as const;
  assert.ok(verify("sha256", Buffer.from(`${header}.${claims}`), key, Buffer.from(signature, "base64url")));
  assert.equal(providerToken(keys, new Date(now.getTime() + 49 * 60_000)), jwt);
  assert.notEqual(providerToken(keys, new Date(now.getTime() + 51 * 60_000)), jwt);
});

test("アプリが読む形で送る", async (t) => {
  const { received, send } = await apns(t, { status: 200 });
  assert.equal(await send(), "sent");
  const [{ headers, body }] = received;
  assert.equal(headers[":path"], `/3/device/${token}`);
  assert.equal(headers["apns-topic"], "com.gucchii.sekiso");
  assert.ok(Buffer.byteLength(String(headers["apns-collapse-id"])) <= 64);
  assert.deepEqual(JSON.parse(body), {
    aps: { alert: { title: message.title, body: "benchy" }, sound: "default" },
    path: "/prints/1",
  });
});

test("失効・拒否・応答なし・接続できないを区別する", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.equal(await (await apns(t, { status: 410, reason: "Unregistered" })).send(), "gone");
  assert.equal(await (await apns(t, { status: 400, reason: "BadDeviceToken" })).send(), "gone");
  assert.equal(await (await apns(t, { status: 403, reason: "InvalidProviderToken" })).send(), "failed");
  assert.equal(await (await apns(t, null)).send(), "unknown");
  assert.equal(await sendApns(target, message, keys, { origin: "http://127.0.0.1:1", timeoutMs: 300 }), "failed");
});
