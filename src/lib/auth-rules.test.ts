import assert from "node:assert/strict";
import { test } from "node:test";
import { getAllowedEmail, isRetryableAuthError } from "./auth-rules.ts";

const confirmed = (email: string) => ({ email, email_confirmed_at: "2026-01-01T00:00:00Z" });

test("許可リストにあるメールだけを通す", () => {
  const list = "owner@example.com, Second@example.com";
  assert.equal(getAllowedEmail(confirmed("owner@example.com"), list), "owner@example.com");
  assert.equal(getAllowedEmail(confirmed("second@example.com"), list), "second@example.com");
  assert.equal(getAllowedEmail(confirmed("other@example.com"), list), null);
});

test("許可リストが空なら全員を拒否する", () => {
  assert.equal(getAllowedEmail(confirmed("owner@example.com"), ""), null);
  assert.equal(getAllowedEmail(confirmed("owner@example.com"), " , "), null);
});

test("未確認のメール・未ログインを拒否する", () => {
  assert.equal(getAllowedEmail({ email: "owner@example.com" }, "owner@example.com"), null);
  assert.equal(getAllowedEmail(null, "owner@example.com"), null);
});

test("通信不達とレート制限だけを再試行できる失敗とみなす", () => {
  assert.equal(isRetryableAuthError({ name: "AuthRetryableFetchError" }), true);
  assert.equal(isRetryableAuthError({ status: 429 }), true);
  assert.equal(isRetryableAuthError({ name: "AuthSessionMissingError", status: 400 }), false);
  assert.equal(isRetryableAuthError(null), false);
});
