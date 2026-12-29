import assert from "node:assert/strict";
import { test } from "node:test";
import { isNativeAppRequest } from "./auth-native.ts";

const SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

test("iOSアプリからのリクエストだけを、アプリと扱う", () => {
  assert.equal(isNativeAppRequest(`${SAFARI} SekisoIOS/1.0`), true);
  assert.equal(isNativeAppRequest(`${SAFARI} Safari/604.1`), false);
  assert.equal(isNativeAppRequest(null), false);
});
