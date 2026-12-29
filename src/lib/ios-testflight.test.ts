import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { changedFiles, pickGroup } from "../../ios/scripts/testflight.mjs";

test("最後に配ったコミットと比べ、まだ配っていなければ null", () => {
  assert.equal(changedFiles(() => ""), null);
  const calls: string[][] = [];
  const run = (...args: string[]) => {
    calls.push(args);
    return args[0] === "tag" ? "ios-testflight/1201\nios-testflight/901" : "ios/Sekiso/AppConfig.swift";
  };
  assert.deepEqual(changedFiles(run), ["ios/Sekiso/AppConfig.swift"]);
  assert.deepEqual(calls[1].slice(0, 4), ["diff", "--name-only", "ios-testflight/1201", "HEAD"]);
});

test("内部グループは、1つに決まるときだけ選ぶ", () => {
  const group = (name: string, isInternalGroup = true) => ({ attributes: { name, isInternalGroup } });
  const [a, b, outside] = [group("A"), group("B"), group("外部", false)];
  assert.equal(pickGroup([a, outside], ""), a);
  assert.equal(pickGroup([a, b], "B"), b);
  assert.throws(() => pickGroup([a, b], ""));
  assert.throws(() => pickGroup([outside], "外部"));
});

test("Bundle IDが、アプリ・配布・通知の送信先で揃っている", () => {
  const id = readFileSync("ios/project.yml", "utf8").match(/PRODUCT_BUNDLE_IDENTIFIER: (\S+)/)?.[1];
  assert.ok(id);
  for (const file of ["ios/scripts/testflight.mjs", "src/lib/push/apns.ts"]) {
    assert.ok(readFileSync(file, "utf8").includes(`"${id}"`), file);
  }
});
