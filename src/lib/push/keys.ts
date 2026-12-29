import { createECDH, createPrivateKey } from "node:crypto";
import type { VapidSigningKeys } from "./vapid.ts";

/** 送信先が連絡先として使うURL（RFC 8292 §2.1） */
const SUBJECT = "https://sekiso.gucchii.com";

/**
 * `VAPID_PRIVATE_KEY`（32バイトの16進）から署名の鍵を作る。公開鍵は秘密鍵から計算するので、
 * 環境変数は1つで済み、2つが食い違うこともない。未設定・不正なら null（通知の機能を出さない）。
 */
export function loadVapidKeys(value: string | undefined): VapidSigningKeys | null {
  if (!value || !/^[0-9a-f]{64}$/i.test(value)) return null;
  const d = Buffer.from(value, "hex");
  const ecdh = createECDH("prime256v1");
  try {
    ecdh.setPrivateKey(d);
  } catch {
    return null;
  }
  const point = ecdh.getPublicKey();
  const privateKey = createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: point.subarray(1, 33).toString("base64url"),
      y: point.subarray(33, 65).toString("base64url"),
      d: d.toString("base64url"),
    },
    format: "jwk",
  });
  return { publicKey: point.toString("base64url"), privateKey, subject: SUBJECT };
}
