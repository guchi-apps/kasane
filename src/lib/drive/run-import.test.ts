import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { DriveError, type DriveSource } from "./client.ts";
import { runImport } from "./run-import.ts";

test("失敗の結果には、最後に成功した日時を引き継ぐ", async (t) => {
  t.mock.method(console, "error", () => {});
  const at = "2026-01-02T03:04:05.000Z";
  let value = JSON.stringify({ ok: true, at, added: 1, changed: 0, missing: 0 });
  const prisma = {
    appSetting: {
      findUnique: async () => ({ value }),
      upsert: async (args: { update: { value: string } }) => (value = args.update.value),
    },
  } as unknown as PrismaClient;
  const source = {
    list: async () => {
      throw new DriveError("読み取れませんでした");
    },
  } as unknown as DriveSource;

  // 失敗が続いても残る
  for (let count = 0; count < 2; count++) {
    const result = await runImport(prisma, source);
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.lastOkAt, at);
  }
});
