// ブラウザ側で使う判定。`node:` の機能は使わない。

/**
 * 購読がいまの公開鍵（base64url）で作られたものか。鍵を替えると、前の鍵の購読には届かなくなる。
 * 購読の鍵を読めないブラウザでは見分けられないので、使えるものとして扱う。
 */
export function matchesPublicKey(subscribed: ArrayBuffer | null | undefined, publicKey: string): boolean {
  if (!subscribed) return true;
  const encoded = btoa(String.fromCharCode(...new Uint8Array(subscribed)));
  return encoded.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === publicKey;
}
