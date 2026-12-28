import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { devLoginCookieValue, isDevLoginEnabled, verifyDevLoginCookie } from "./dev-login.ts";

const env = process.env as Record<string, string | undefined>;
const original = { ...env };

afterEach(() => {
  for (const key of ["NODE_ENV", "CI_LOGIN_BYPASS_SECRET"]) {
    if (original[key] === undefined) delete env[key];
    else env[key] = original[key];
  }
});

test("開発環境でシークレットがあるときだけ有効になる", () => {
  env.NODE_ENV = "development";
  env.CI_LOGIN_BYPASS_SECRET = "secret";
  const value = devLoginCookieValue();
  assert.ok(value);
  assert.equal(verifyDevLoginCookie(value), "dev-login@kasane.local");
  assert.equal(verifyDevLoginCookie("wrong"), null);
  assert.equal(verifyDevLoginCookie("0".repeat(value.length)), null);
  assert.equal(verifyDevLoginCookie(undefined), null);
});

test("本番ではシークレットと正しいCookieがあっても無効になる", () => {
  env.NODE_ENV = "development";
  env.CI_LOGIN_BYPASS_SECRET = "secret";
  const value = devLoginCookieValue() ?? undefined;
  env.NODE_ENV = "production";
  assert.equal(isDevLoginEnabled(), false);
  assert.equal(devLoginCookieValue(), null);
  assert.equal(verifyDevLoginCookie(value), null);
});

test("シークレットが未設定・空なら無効になる", () => {
  env.NODE_ENV = "development";
  delete env.CI_LOGIN_BYPASS_SECRET;
  assert.equal(isDevLoginEnabled(), false);
  env.CI_LOGIN_BYPASS_SECRET = "";
  assert.equal(isDevLoginEnabled(), false);
});
