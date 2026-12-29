import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { normalizeDocument } from "../filament/calc.ts";
import { parseQuery, querySpools, SOURCES, TABLE_EXPOSURE } from "./catalog.ts";

const document = normalizeDocument({
  active_id: "b",
  spools: [
    { id: "a", name: "A", material: "PLA", net_g: 1000, usages: [{ id: "u", date: "2026-09-01", grams: 100 }] },
    { id: "b", name: "B", material: "PETG", net_g: 1000 },
    { id: "c", name: "C", material: "PLA", net_g: 1000, archived: true },
  ],
});
const names = (query: object) => querySpools(document, { limit: 20, ...query }).items.map((item) => item.name);

test("使用中を先頭にし、使い切りは指定したときだけ末尾に出す", () => {
  assert.deepEqual(names({}), ["B", "A"]);
  assert.deepEqual(names({ includeArchived: true }), ["B", "A", "C"]);
  assert.deepEqual(names({ material: "PLA" }), ["A"]);
  const cut = querySpools(document, { limit: 1 });
  assert.deepEqual([cut.items.length, cut.hasMore], [1, true]);
});

test("返す項目は目録と一致する", () => {
  const [, a] = querySpools(document, { limit: 20 }).items;
  assert.deepEqual(Object.keys(a), SOURCES[0].fields.map((item) => item.name));
  assert.deepEqual([a.remainingG, a.remainingPercent], [900, 90]);
});

test("条件の誤りは400、目録に無い情報は404", () => {
  const status = (body: unknown) => {
    const parsed = parseQuery(body);
    return parsed.ok ? 200 : parsed.status;
  };
  const source = "filament_spools";
  assert.equal(status({ source, params: { material: "PLA", includeArchived: true }, limit: 50 }), 200);
  assert.equal(status({ source }), 200);
  assert.equal(status({ source: "works" }), 404);
  for (const body of [
    null,
    {},
    { source, params: [] },
    { source, params: { x: 1 } },
    { source, params: { material: "木" } },
    { source, params: { includeArchived: "true" } },
    { source, limit: 0 },
    { source, limit: 51 },
  ]) {
    assert.equal(status(body), 400, JSON.stringify(body));
  }
});

test("全テーブルの公開可否が宣言されている", () => {
  const schema = readFileSync(new URL("../../../prisma/schema.prisma", import.meta.url), "utf8");
  const models = [...schema.matchAll(/^model\s+(\w+)/gm)].map((match) => match[1]);
  assert.deepEqual(Object.keys(TABLE_EXPOSURE).sort(), models.sort());
  const exposed = new Set<string>();
  for (const [name, entry] of Object.entries(TABLE_EXPOSURE)) {
    if ("hidden" in entry) assert.ok(entry.hidden.trim(), name);
    else entry.expose.forEach((source) => exposed.add(source));
  }
  assert.deepEqual([...exposed].sort(), SOURCES.map((source) => source.name).sort());
});
