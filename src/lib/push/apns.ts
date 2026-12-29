/**
 * iOSアプリ（`ios/`）への通知（APNs）。WKWebViewにはWeb Pushが無いので、アプリが受け取った端末トークンへ直接送る。
 *
 * 登録は Web Push と同じ `push_subscriptions` に置く。**endpoint は、その端末へ送るときのAPNsのURLそのもの**
 * （開発ビルドとTestFlightで接続先が違うので、端末ごとの環境もここに入る）。暗号化の鍵は要らないので空にする。
 */
import { createHash, createPrivateKey, sign, type KeyObject } from "node:crypto";
import { connect } from "node:http2";
import { TTL_SECONDS, type PushMessage, type PushResult, type PushTarget } from "./send.ts";

/** アプリのBundle ID（`ios/project.yml`） */
const TOPIC = "com.gucchii.sekiso";
const PRODUCTION = "https://api.push.apple.com";
const SANDBOX = "https://api.sandbox.push.apple.com";
const TIMEOUT_MS = 10_000;
/** 同じ署名を使い回す時間。Appleは20分より短い間隔での作り直しを断り、60分を過ぎたものを受け付けない */
const TOKEN_SECONDS = 50 * 60;

export type ApnsKeys = { keyId: string; teamId: string; privateKey: KeyObject };

/** 3つの環境変数が揃っていて読めるときだけ鍵を返す。`APNS_KEY_P8` は .p8 をbase64の1行にしたもの */
export function loadApnsKeys(env: Record<string, string | undefined>): ApnsKeys | null {
  const { APNS_KEY_ID: keyId, APNS_TEAM_ID: teamId, APNS_KEY_P8: p8 } = env;
  if (!keyId || !teamId || !p8) return null;
  try {
    return { keyId, teamId, privateKey: createPrivateKey(Buffer.from(p8, "base64").toString("utf8")) };
  } catch {
    return null;
  }
}

/** アプリが送ってきた端末トークンを、登録の形にする */
export function parseApnsDevice(body: unknown): PushTarget | null {
  if (typeof body !== "object" || body === null) return null;
  const { token, sandbox } = body as { token?: unknown; sandbox?: unknown };
  if (typeof token !== "string" || !/^[0-9a-f]{64,200}$/.test(token) || typeof sandbox !== "boolean") return null;
  return { endpoint: `${sandbox ? SANDBOX : PRODUCTION}/3/device/${token}`, p256dh: "", auth: "" };
}

export const isApnsEndpoint = (endpoint: string) => [PRODUCTION, SANDBOX].includes(new URL(endpoint).origin);

let cached: { keys: string; issuedAt: number; value: string } | null = null;

export function providerToken({ keyId, teamId, privateKey }: ApnsKeys, now = new Date()): string {
  const seconds = Math.floor(now.getTime() / 1000);
  const keys = `${teamId}.${keyId}`;
  if (cached?.keys === keys && seconds - cached.issuedAt < TOKEN_SECONDS) return cached.value;
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const input = `${encode({ alg: "ES256", kid: keyId })}.${encode({ iss: teamId, iat: seconds })}`;
  const signature = sign("sha256", Buffer.from(input), { key: privateKey, dsaEncoding: "ieee-p1363" });
  cached = { keys, issuedAt: seconds, value: `${input}.${signature.toString("base64url")}` };
  return cached.value;
}

/** 1台へ送る。`origin` はテストで接続先を差し替えるためのもの */
export function sendApns(
  target: PushTarget,
  message: PushMessage,
  keys: ApnsKeys,
  { origin = new URL(target.endpoint).origin, timeoutMs = TIMEOUT_MS } = {},
): Promise<PushResult> {
  return new Promise((resolve) => {
    const session = connect(origin);
    let connected = false;
    let done = false;
    const finish = (result: PushResult, problem?: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      session.destroy();
      if (problem) console.error(`[push] APNsへ送れませんでした (${problem})`);
      resolve(result);
    };
    // つながった後に応答が無いときは、届いたかどうか分からない（送り直さない）
    const lost = (reason: string) => finish(connected ? "unknown" : "failed", reason);
    const timer = setTimeout(() => lost("timeout"), timeoutMs);
    session.on("connect", () => (connected = true));
    session.on("error", (error) => lost(error.name));

    const request = session.request({
      ":method": "POST",
      ":path": new URL(target.endpoint).pathname,
      authorization: `bearer ${providerToken(keys)}`,
      "apns-topic": TOPIC,
      "apns-push-type": "alert",
      "apns-priority": "10",
      "apns-expiration": String(Math.floor(Date.now() / 1000) + TTL_SECONDS),
      // 64バイトまでなので、印刷ごとのキーはハッシュにする
      "apns-collapse-id": createHash("sha256").update(message.tag).digest("base64url"),
    });
    let status = 0;
    let text = "";
    request.setEncoding("utf8");
    request.on("response", (headers) => (status = Number(headers[":status"])));
    request.on("data", (chunk: string) => (text += chunk));
    request.on("error", (error) => lost(error.name));
    request.on("close", () => {
      if (status === 0) return lost("no response");
      if (status === 200) return finish("sent");
      const reason = text.match(/"reason"\s*:\s*"(\w+)"/)?.[1] ?? "";
      if (status === 410 || reason === "BadDeviceToken") return finish("gone");
      finish("failed", `${status} ${reason}`);
    });
    request.end(
      JSON.stringify({
        aps: { alert: { title: message.title, body: message.body }, sound: "default" },
        path: message.path,
      }),
    );
  });
}
