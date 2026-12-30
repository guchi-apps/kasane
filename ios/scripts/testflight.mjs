#!/usr/bin/env node
/**
 * TestFlightへの配布（.github/workflows/ios-testflight.yml）で使う、判定とApp Store Connect APIの操作。
 *
 *   node ios/scripts/testflight.mjs decide                        配布が要るかを JSON で出す
 *   node ios/scripts/testflight.mjs build-exists <版> <ビルド番号>   true / false を出す
 *   node ios/scripts/testflight.mjs distribute <版> <ビルド番号>     処理を待ち、内部グループへ配る
 *
 * 環境変数: ASC_KEY_ID・ASC_ISSUER_ID・ASC_KEY_P8（.p8 をbase64の1行にしたもの）、
 * TESTFLIGHT_GROUP（内部グループの名前。1つだけなら省ける）
 */
import { execFileSync } from "node:child_process";
import { createPrivateKey, sign } from "node:crypto";
import { fileURLToPath } from "node:url";

const BUNDLE_ID = "com.gucchii.sekiso";
/** 配り終えたコミットに付けるタグ。失敗した配布の変更を次の判定に残すため、付けるのは最後 */
const TAG_PREFIX = "ios-testflight/";
/** アプリの中身になるもの。これ以外（Web版・README・scripts）の変更では配らない */
const APP_PATHS = ["ios/Sekiso", "ios/ProgressWidget", "ios/Shared", "ios/Sekiso.xcodeproj"];

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

/** 最後に配ったコミットから、アプリの中身が変わったファイル。まだ配っていなければ null */
export function changedFiles(run = git) {
  const [last] = run("tag", "--list", `${TAG_PREFIX}*`, "--sort=-version:refname").split("\n").filter(Boolean);
  if (!last) return null;
  return run("diff", "--name-only", last, "HEAD", "--", ...APP_PATHS).split("\n").filter(Boolean);
}

export function pickGroup(groups, name) {
  const internal = groups.filter((group) => group.attributes.isInternalGroup);
  const found = name ? internal.filter((group) => group.attributes.name === name) : internal;
  if (found.length === 1) return found[0];
  throw new Error(`内部テストグループを1つに決められません（${found.length}件）。変数 TESTFLIGHT_GROUP に名前を入れてください`);
}

function token() {
  const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 } = process.env;
  if (!ASC_KEY_ID || !ASC_ISSUER_ID || !ASC_KEY_P8) throw new Error("ASC_KEY_ID・ASC_ISSUER_ID・ASC_KEY_P8 が要ります");
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = { iss: ASC_ISSUER_ID, iat: now, exp: now + 600, aud: "appstoreconnect-v1" };
  const input = `${encode({ alg: "ES256", kid: ASC_KEY_ID, typ: "JWT" })}.${encode(claims)}`;
  const key = createPrivateKey(Buffer.from(ASC_KEY_P8, "base64").toString("utf8"));
  return `${input}.${sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

/** 読み取りの一時的な失敗（通信・5xx・429）は、待っている間に起きても止めないように試し直す */
async function api(path, body) {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    }).catch((error) => ({ ok: false, status: 0, text: async () => error.message }));
    const text = await response.text();
    if (response.ok) return text ? JSON.parse(text) : {};
    const temporary = response.status === 0 || response.status === 429 || response.status >= 500;
    if (body || !temporary || attempt === 4) {
      throw new Error(`App Store Connect APIが失敗しました（${path.split("?")[0]}: ${response.status} ${text.slice(0, 300)}）`);
    }
    await sleep(attempt * 5000);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function findApp() {
  const { data } = await api(`/v1/apps?filter[bundleId]=${BUNDLE_ID}`);
  // この絞り込みは前方一致なので、同じ名前で始まる別のアプリを除く
  return data.find((app) => app.attributes.bundleId === BUNDLE_ID) ?? null;
}

async function findBuild(version, number) {
  const app = await findApp();
  if (!app) throw new Error(`App Store Connectに ${BUNDLE_ID} のアプリがありません`);
  const query = `filter[app]=${app.id}&filter[version]=${number}&filter[preReleaseVersion.version]=${version}`;
  const { data } = await api(`/v1/builds?${query}`);
  return { app, build: data[0] ?? null };
}

async function waitFor(label, minutes, check) {
  const deadline = Date.now() + minutes * 60_000;
  for (;;) {
    const { value, state } = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`${label}が${minutes}分で終わりませんでした（${state}）。失敗したジョブを再実行してください`);
    console.log(`${label}を待っています（${state}）`);
    await sleep(30_000);
  }
}

async function distribute(version, number) {
  const { app, build } = await waitFor("ビルドの処理", 40, async () => {
    const found = await findBuild(version, number);
    const state = found.build?.attributes.processingState ?? "未着";
    if (state === "FAILED" || state === "INVALID") throw new Error(`ビルドの処理が ${state} で終わりました。TestFlightの画面で理由を確かめてください`);
    return { value: state === "VALID" && found, state };
  });

  const { data: groups } = await api(`/v1/apps/${app.id}/betaGroups?limit=200`);
  const group = pickGroup(groups, process.env.TESTFLIGHT_GROUP);
  // 全ビルドを自動で受け取るグループには、割り当てられない
  if (!group.attributes.hasAccessToAllBuilds) {
    await api(`/v1/betaGroups/${group.id}/relationships/builds`, { data: [{ type: "builds", id: build.id }] });
  }

  await waitFor("内部テストの開始", 15, async () => {
    const { data } = await api(`/v1/builds/${build.id}/buildBetaDetail`);
    const state = data.attributes.internalBuildState;
    if (["MISSING_EXPORT_COMPLIANCE", "PROCESSING_EXCEPTION", "EXPIRED"].includes(state)) {
      throw new Error(`内部テストを始められません（${state}）。TestFlightの画面で確かめてください`);
    }
    return { value: state === "IN_BETA_TESTING" || state === "READY_FOR_BETA_TESTING", state };
  });
  console.log(`${version} (${number}) を「${group.attributes.name}」へ配りました`);
}

async function decide() {
  const files = changedFiles();
  if (files?.length === 0) return { needed: false, reason: "アプリの中身に変更がありません（Web版だけの更新）" };
  // 登録が済むまでは、公開のたびに失敗させない。印が進まないので、登録した後の公開で配られる
  if (!(await findApp())) return { needed: false, reason: "App Store Connectにアプリがまだ登録されていません（ios/README.md）" };
  return { needed: true, reason: files ? `変更: ${files.join(" ")}` : "初めての配布" };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, version, number] = process.argv.slice(2);
  try {
    if (command === "decide") console.log(JSON.stringify(await decide()));
    else if (command === "build-exists" && number) console.log((await findBuild(version, number)).build !== null);
    else if (command === "distribute" && number) await distribute(version, number);
    else throw new Error("使い方: testflight.mjs decide | build-exists <版> <ビルド番号> | distribute <版> <ビルド番号>");
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
