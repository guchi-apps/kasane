import assert from "node:assert/strict";
import { test } from "node:test";
import { getRequestOrigin, safeNextPath } from "./request-origin.ts";

test("プロキシが渡すHostとプロトコルから公開オリジンを組み立てる", () => {
  const headers = { host: "kasane.gucchii.com", "x-forwarded-proto": "https, http" };
  const request = new Request("http://localhost:3101/login", { headers });
  assert.equal(getRequestOrigin(request), "https://kasane.gucchii.com");
});

test("アプリ内のパスはそのまま通す", () => {
  assert.equal(safeNextPath("/settings?tab=a#b"), "/settings?tab=a#b");
});

test("別オリジンへ出る戻り先は通さない", () => {
  for (const value of [null, "", "settings", "https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/..//evil.example", "/.//evil.example", "/%2e%2e//evil.example"]) {
    assert.equal(safeNextPath(value), "/", JSON.stringify(value));
  }
});
