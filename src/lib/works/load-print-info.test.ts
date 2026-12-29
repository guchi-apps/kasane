import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { loadPrintInfo, MAX_PRINT_FILE_BYTES } from "./load-print-info.ts";
import { resetFileReader } from "./source.ts";

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
process.env.GOOGLE_SERVICE_ACCOUNT_KEY = Buffer.from(
  JSON.stringify({ client_email: "dummy@example.com", private_key: privateKey }),
).toString("base64");
process.env.DRIVE_FOLDER_ID = "dummy";

const file = { driveFileId: "dummy", type: "3mf", md5: "a" };

/** ドライブの応答を差し替えて、画面に出る文言を確かめる */
async function messageFor(stat: () => Response, body = Buffer.alloc(0)) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("oauth2")) return Response.json({ access_token: "dummy" });
    return url.includes("alt=media") ? new Response(new Uint8Array(body), { status: 206 }) : stat();
  };
  resetFileReader();
  try {
    await loadPrintInfo(file);
    return "";
  } catch (error) {
    return (error as Error).message;
  } finally {
    globalThis.fetch = original;
  }
}

test("収集が受け取れない大きさのファイルは、読む前に断る", async () => {
  const size = String(MAX_PRINT_FILE_BYTES + 1);
  assert.match(await messageFor(() => Response.json({ md5Checksum: "a", size })), /100MBを超える/);
});

test("待っても直らない失敗は、開き直しを案内しない", async () => {
  assert.match(await messageFor(() => Response.json({ trashed: true })), /ゴミ箱/);
  assert.match(await messageFor(() => new Response("", { status: 404 })), /ドライブにファイルがありません/);
  const broken = await messageFor(() => Response.json({ md5Checksum: "a", size: "100" }), Buffer.alloc(100));
  assert.match(broken, /スライスし直して/);
});
