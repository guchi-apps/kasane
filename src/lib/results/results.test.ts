import assert from "node:assert/strict";
import { test } from "node:test";
import { stripJpegMetadata } from "./jpeg.ts";
import { formatMm, groupFits, parseFit, parseResult, ResultError, parsePrintDate, printDateColumns } from "./results.ts";

const segment = (marker: number, body: string) => {
  const data = Buffer.from(body, "latin1");
  return Buffer.concat([Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 0xff]), data]);
};
const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);
const scan = Buffer.concat([segment(0xda, "abc"), Buffer.from([1, 0xff, 0x00, 2, 0xff, 0xd0, 3])]);

test("位置情報の入る区間と、終わりの後ろを捨てる", () => {
  const base = [segment(0xe0, "JFIF\0"), segment(0xdb, "table")];
  const input = Buffer.concat([
    SOI,
    base[0],
    segment(0xe1, "Exif\0\0GPS"),
    base[1],
    segment(0xe2, "MPF\0"),
    segment(0xfe, "comment"),
    scan,
    // 段階的に表示するJPEGは、本体の間にも区間が入る
    segment(0xe1, "http://ns.adobe.com/xap GPS"),
    scan,
    EOI,
    SOI,
    segment(0xe1, "Exif GPS"),
  ]);
  const expected = Buffer.concat([SOI, ...base, scan, scan, EOI]);
  assert.deepEqual(Buffer.from(stripJpegMetadata(input)!), expected);
});

test("JPEGとして読めないものは受けない", () => {
  for (const data of [
    Buffer.from("<html>"),
    SOI,
    Buffer.concat([SOI, EOI]),
    Buffer.concat([SOI, scan]),
    Buffer.concat([SOI, Buffer.from([0xff, 0xe1, 0xff, 0xff, 1])]),
  ]) {
    assert.equal(stripJpegMetadata(data), null);
  }
});

const form = (values: Record<string, unknown>) => (key: string) => values[key];

test("出来は4つから選ぶ", () => {
  assert.deepEqual(parseResult(form({ outcome: "flawed", memo: " 反った " })), { outcome: "flawed", resultMemo: "反った" });
  assert.deepEqual(parseResult(form({ outcome: "aborted" })), { outcome: "aborted", resultMemo: null });
  for (const outcome of [undefined, "skipped", "toString"]) {
    assert.throws(() => parseResult(form({ outcome })), ResultError);
  }
});

test("はめ合いの入力を整える", () => {
  const input = { partner: " φ８　 マグネット ", designMm: "８．２", clearanceMm: "0.1", verdict: "just" };
  assert.deepEqual(parseFit(form(input)), { partner: "φ8 マグネット", designMm: 8.2, clearanceMm: 0.1, verdict: "just" });
  for (const wrong of [
    { partner: " " },
    { designMm: "" },
    { designMm: "1e2" },
    { clearanceMm: "6" },
    { verdict: "constructor" },
  ]) {
    assert.throws(() => parseFit(form({ ...input, ...wrong })), ResultError);
  }
});

test("相手ごとに隙間の小さい順", () => {
  const fit = (partner: string, clearanceMm: number, verdict: string) => ({ partner, clearanceMm, verdict, designMm: 8 });
  const groups = groupFits([fit("m3 ネジ", 0.2, "just"), fit("M3 ネジ", 0.1, "tight"), fit("M3 ネジ", 0.2, "just"), fit("A", 0, "loose")]);
  assert.deepEqual(groups.map((group) => [group.partner, group.just, group.fits.length]), [["A", [], 1], ["M3 ネジ", [0.2], 3]]);
  assert.deepEqual([formatMm(0.1), formatMm(0.125), formatMm(-0.05), formatMm(8)], ["0.10", "0.125", "-0.05", "8.00"]);
});

test("印刷日は、実在する今日までの日付だけを受ける", () => {
  // 日本時間では翌日の 2026-12-29 になる時刻
  const now = new Date("2026-12-28T16:00:00Z");
  assert.equal(parsePrintDate("2026-12-29", now)?.toISOString(), "2026-12-29T03:00:00.000Z");
  for (const value of ["2026-12-30", "2026-02-30", "1999-12-31", "2026/12/01"]) {
    assert.throws(() => parsePrintDate(value, now), ResultError);
  }
  for (const value of ["", null]) assert.equal(parsePrintDate(value, now), null);
  assert.deepEqual(printDateColumns(null, now), { startedAt: now, endedAt: now, undated: true });
});
