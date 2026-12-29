import assert from "node:assert/strict";
import { test } from "node:test";
import { checkBearerToken } from "./token.ts";

test("専用トークンが一致するときだけ通す", () => {
  assert.equal(checkBearerToken("Bearer secret", "secret"), "ok");
  for (const header of [null, "", "secret", "Bearer ", "Bearer wrong", "Basic secret"]) {
    assert.equal(checkBearerToken(header, "secret"), "unauthorized", String(header));
  }
  for (const expected of [undefined, ""]) assert.equal(checkBearerToken("Bearer x", expected), "unconfigured");
});
