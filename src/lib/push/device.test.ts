import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesPublicKey } from "./device.ts";
import { loadVapidKeys } from "./keys.ts";

test("前の鍵で作った購読を見分ける", () => {
  const [current, old] = ["1", "2"].map((digit) => loadVapidKeys(digit.repeat(64))!.publicKey);
  const bytes = (key: string) => new Uint8Array(Buffer.from(key, "base64url")).buffer;
  assert.equal(matchesPublicKey(bytes(current), current), true);
  assert.equal(matchesPublicKey(bytes(old), current), false);
  assert.equal(matchesPublicKey(null, current), true);
});
