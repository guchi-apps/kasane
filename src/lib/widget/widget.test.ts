import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPost, STALE_SECONDS } from "../printer/state.ts";
import { buildWidgetStatus } from "./status.ts";
import { createWidgetTokens, UNUSED_DAYS } from "./tokens.ts";

const NOW = new Date("2026-09-21T12:00:00+09:00");
const later = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
const EMAIL = "user@example.com";

type Row = { tokenHash: string; email: string; createdAt: Date; lastUsedAt: Date };

function fakeDb() {
  const rows: Row[] = [];
  type Where = { tokenHash?: string; lastUsedAt?: { lt: Date } };
  const matches = (row: Row, { tokenHash, lastUsedAt }: Where) =>
    (tokenHash === undefined || row.tokenHash === tokenHash) && (!lastUsedAt || row.lastUsedAt < lastUsedAt.lt);
  const widgetToken = {
    create: async ({ data }: { data: Row }) => void rows.push({ ...data }),
    findUnique: async ({ where }: { where: Where }) => rows.find((row) => matches(row, where)) ?? null,
    updateMany: async ({ where, data }: { where: Where; data: Partial<Row> }) =>
      rows.filter((row) => matches(row, where)).forEach((row) => Object.assign(row, data)),
    deleteMany: async ({ where }: { where: Where }) => {
      for (let i = rows.length - 1; i >= 0; i -= 1) if (matches(rows[i], where)) rows.splice(i, 1);
    },
  };
  const db = { widgetToken } as unknown as Parameters<typeof createWidgetTokens>[0];
  return { rows, db };
}

test("発行した鍵だけが通り、DBには鍵そのものを残さない", async () => {
  const { rows, db } = fakeDb();
  const tokens = createWidgetTokens(db, EMAIL);
  const token = await tokens.issue(EMAIL, NOW);
  assert.equal(await tokens.verify(`Bearer ${token}`, NOW), true);
  assert.ok(!JSON.stringify(rows).includes(token));
  for (const given of [null, "", token, "Bearer ", `Bearer ${"a".repeat(43)}`, `Bearer ${rows[0].tokenHash}`]) {
    assert.equal(await tokens.verify(given, NOW), false, String(given));
  }
});

test("無効にした鍵・許可から外れたアカウントの鍵は通らない", async () => {
  const { db } = fakeDb();
  const tokens = createWidgetTokens(db, EMAIL);
  const [first, second] = [await tokens.issue(EMAIL, NOW), await tokens.issue(EMAIL, NOW)];
  await tokens.revoke(null);
  await tokens.revoke(`Bearer ${first}`);
  assert.equal(await tokens.verify(`Bearer ${first}`, NOW), false);
  assert.equal(await tokens.verify(`Bearer ${second}`, NOW), true);
  assert.equal(await createWidgetTokens(db, "other@example.com").verify(`Bearer ${second}`, NOW), false);
  assert.equal(await createWidgetTokens(db, "").verify(`Bearer ${second}`, NOW), false);
});

test("使っているあいだは延び、使わなければ失効して、次の発行で消える", async () => {
  const { rows, db } = fakeDb();
  const tokens = createWidgetTokens(db, EMAIL);
  const authorization = `Bearer ${await tokens.issue(EMAIL, NOW)}`;
  assert.equal(await tokens.verify(authorization, later(UNUSED_DAYS - 1)), true);
  assert.equal(await tokens.verify(authorization, later(UNUSED_DAYS * 2 - 2)), true);
  assert.equal(await tokens.verify(authorization, later(UNUSED_DAYS * 3)), false);
  await tokens.issue(EMAIL, later(UNUSED_DAYS * 3));
  assert.equal(rows.length, 1);
});

const record = (state: string) =>
  applyPost(
    null,
    {
      connected: true,
      report: {
        gcode_state: state,
        mc_percent: 42,
        mc_remaining_time: 80,
        layer_num: 88,
        total_layer_num: 210,
        subtask_name: "benchy",
      },
    },
    NOW,
  ).record;

test("印刷中は進捗と終了の目安を返し、一時停止では目安を返さない", () => {
  assert.deepEqual(buildWidgetStatus(record("RUNNING"), NOW), {
    at: "2026-09-21T12:00:00+09:00",
    state: "printing",
    name: "benchy",
    percent: 42,
    layer: 88,
    totalLayers: 210,
    finishAt: "2026-09-21T13:20:00+09:00",
  });
  const paused = buildWidgetStatus(record("PAUSE"), NOW);
  assert.deepEqual([paused.state, paused.percent, paused.finishAt], ["paused", 42, null]);
});

test("状態が分からないとき・待機中・取り出した後は、前の印刷の値を返さない", () => {
  const stale = new Date(NOW.getTime() + (STALE_SECONDS + 1) * 1000);
  const cases = [
    [buildWidgetStatus(null, NOW), "unknown"],
    [buildWidgetStatus(record("RUNNING"), stale), "unknown"],
    [buildWidgetStatus({ ...record("RUNNING"), connected: false }, NOW), "unknown"],
    [buildWidgetStatus(record("IDLE"), NOW), "idle"],
    [buildWidgetStatus({ ...record("FINISH"), acknowledged: true }, NOW), "idle"],
  ] as const;
  for (const [status, state] of cases) {
    assert.deepEqual([status.state, status.name, status.percent, status.layer], [state, null, null, null]);
  }
  assert.deepEqual([buildWidgetStatus(record("FINISH"), NOW).state, buildWidgetStatus(record("FAILED"), NOW).percent], ["finished", 42]);
});
