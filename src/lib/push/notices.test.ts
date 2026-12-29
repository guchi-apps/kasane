import assert from "node:assert/strict";
import { test } from "node:test";
import { planNotices } from "./notices.ts";

const plan = (jobName: string, newErrors: string[]) =>
  planNotices({
    print: { id: 1, jobName },
    jobKey: null,
    ended: null,
    progress: 3,
    newErrors,
    now: new Date("2030-01-01T00:00:00Z"),
  }).errors;

test("エラーの通知の本文に短い説明が入り、キーは変わらない", () => {
  const [first, second] = plan("sample", ["07FF_8007", "0500_8099"]);
  assert.equal(first.body, "sample・ノズルからフィラメントが出ているか確認してください（07FF_8007）・0500_8099");
  assert.equal(first.key, "print:1:error:07FF_8007");
  assert.equal(second.key, "print:1:error:0500_8099");
});

test("説明を付けると長さを超えるときは、コードだけにする", () => {
  const name = "a".repeat(470);
  assert.equal(plan(name, ["07FF_8007"])[0].body, `${name}・07FF_8007`);
});
