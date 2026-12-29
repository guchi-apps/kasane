import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { test } from "node:test";
import { encryptRecord } from "./encrypt.ts";
import { loadVapidKeys } from "./keys.ts";
import { buildVapidAuthorization } from "./vapid.ts";

test("RFC 8291 §5 の例と暗号文が一致する", () => {
  const expected = Buffer.from(
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
      "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
      "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    "base64url",
  );
  const actual = encryptRecord(Buffer.from("When I grow up, I want to be a watermelon"), {
    userPublicKey: Buffer.from(
      "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
      "base64url",
    ),
    authSecret: Buffer.from("BTBZMqHH6r4Tts7J_aSIgg", "base64url"),
    localPrivateKey: Buffer.from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url"),
    salt: expected.subarray(0, 16),
  });
  assert.deepEqual(actual, expected);
});

test("VAPIDの署名を、ブラウザへ渡す公開鍵で検証できる", () => {
  const keys = loadVapidKeys("01".repeat(32));
  assert.ok(keys);
  const now = new Date("2026-12-28T00:00:00Z");
  const header = buildVapidAuthorization("https://push.example.com/a/b", keys, now);
  const [, head, claims, signature, publicKey] = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header) ?? [];
  assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url").toString()), {
    aud: "https://push.example.com",
    exp: now.getTime() / 1000 + 12 * 60 * 60,
    sub: keys.subject,
  });
  const point = Buffer.from(publicKey, "base64url");
  assert.equal(point.length, 65);
  const key = createPublicKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: point.subarray(1, 33).toString("base64url"),
      y: point.subarray(33).toString("base64url"),
    },
    format: "jwk",
  });
  assert.ok(
    verify("sha256", Buffer.from(`${head}.${claims}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")),
  );
});

test("鍵が未設定・不正なら通知を使わない", () => {
  for (const value of [undefined, "", "zz", "00".repeat(32), "ff".repeat(32)]) assert.equal(loadVapidKeys(value), null);
});
