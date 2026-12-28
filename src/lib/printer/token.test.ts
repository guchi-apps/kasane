import assert from "node:assert/strict";
import { test } from "node:test";
import { checkIngestToken } from "./token.ts";

test("専用トークンが一致するときだけ通す", () => {
  assert.equal(checkIngestToken("Bearer secret", "secret"), "ok");
  for (const header of [null, "", "secret", "Bearer ", "Bearer wrong", "Basic secret"]) {
    assert.equal(checkIngestToken(header, "secret"), "unauthorized", String(header));
  }
  for (const expected of [undefined, ""]) assert.equal(checkIngestToken("Bearer x", expected), "unconfigured");
});
