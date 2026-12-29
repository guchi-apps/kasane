import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { createDriveSource, readDriveConfig } from "./client.ts";

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const encoded = Buffer.from(
  JSON.stringify({ client_email: "reader@example.invalid", private_key: privateKey }),
).toString("base64");

test("base64の鍵ファイルを読み、欠けていれば未設定にする", () => {
  const config = readDriveConfig({ GOOGLE_SERVICE_ACCOUNT_KEY: encoded, DRIVE_FOLDER_ID: "root" });
  assert.equal(config?.email, "reader@example.invalid");
  assert.equal(readDriveConfig({ GOOGLE_SERVICE_ACCOUNT_KEY: encoded }), null);
  assert.equal(readDriveConfig({ GOOGLE_SERVICE_ACCOUNT_KEY: "壊れた値", DRIVE_FOLDER_ID: "root" }), null);
});

test("サブフォルダとページをたどり、ドライブのAPIはGETだけを呼ぶ", async (t) => {
  const folder = "application/vnd.google-apps.folder";
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    calls.push(`${init.method ?? "GET"} ${url.host}`);
    if (url.host === "oauth2.googleapis.com") return Response.json({ access_token: "token" });
    if (url.pathname.endsWith("/root")) return Response.json({ id: "root", mimeType: folder });
    const query = url.searchParams.get("q") ?? "";
    if (query.startsWith("'sub'")) return Response.json({ files: [{ id: "b", name: "b.stl" }] });
    if (url.searchParams.has("pageToken")) {
      // sekisoがスライスして置いた結果は、一覧に入れない
      const sliced = { id: "c", name: "a.gcode.3mf", properties: { sekisoSlice: "1" } };
      return Response.json({ files: [{ id: "a", name: "a.stl" }, sliced] });
    }
    return Response.json({ files: [{ id: "sub", name: "分類", mimeType: folder }], nextPageToken: "2" });
  });

  const config = readDriveConfig({ GOOGLE_SERVICE_ACCOUNT_KEY: encoded, DRIVE_FOLDER_ID: "root" })!;
  const entries = await createDriveSource(config).list();
  assert.deepEqual(
    entries.map((entry) => entry.segments.join("/")),
    ["a.stl", "分類/b.stl"],
  );
  assert.deepEqual(
    calls.filter((call) => !call.startsWith("GET")),
    ["POST oauth2.googleapis.com"],
  );
});
