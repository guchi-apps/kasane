// 開発・CI用のダミーデータを投入する。何度実行しても結果は同じ。
// 業務テーブルを足したIssueで、画面の確認に要るデータをここへ足していく。
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { sample3mf, sampleStl } from "../src/lib/works/dev-files.ts";

// 接続先がローカルのときだけ動かす。本番DBへ流さないための最後の砦。
const host = new URL(process.env.DATABASE_URL ?? "mysql://unset").hostname;
if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(host)) {
  console.error(`ダミーデータの投入を中止しました（接続先: ${host}）。ローカルのDBにだけ実行できます。`);
  process.exit(1);
}

const SAMPLE_JPEG =
  "/9j/4AAQSkZJRgABAQAAAAAAAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABv/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AL4AKRv/2Q==";

const prisma = new PrismaClient();
try {
  await prisma.appSetting.upsert({
    where: { key: "seeded" },
    create: { key: "seeded", value: "dev" },
    update: { value: "dev" },
  });
  // 画面の確認用の架空の作品。
  const work =
    (await prisma.work.findFirst({ where: { name: "サンプルの箱" } })) ??
    (await prisma.work.create({ data: { name: "サンプルの箱", category: "サンプル" } }));
  const sample = [
    { driveFileId: "seed-1", path: "サンプル/サンプルの箱_v1.stl", type: "stl", present: false },
    { driveFileId: "seed-2", path: "サンプル/サンプルの箱_v2.3mf", type: "3mf", present: true },
  ];
  for (const file of sample) {
    await prisma.workFile.upsert({
      where: { driveFileId: file.driveFileId },
      create: { ...file, workId: work.id, size: 1024, modifiedAt: new Date("2026-01-01"), sliced: false },
      update: {},
    });
  }

  // 「印刷する」の確認用のスライス済みファイル。md5は開発サーバーが返す中身と揃える
  const sliced = sample3mf();
  const slicedData = {
    workId: work.id,
    path: "サンプル/サンプルの箱_v2.gcode.3mf",
    type: "3mf",
    size: sliced.length,
    md5: createHash("md5").update(sliced).digest("hex"),
    modifiedAt: new Date("2026-01-01"),
    sliced: true,
    present: true,
  };
  await prisma.workFile.upsert({
    where: { driveFileId: "seed-5" },
    create: { driveFileId: "seed-5", ...slicedData },
    update: slicedData,
  });

  // 3D表示と編集・統合の確認用。中身は開発サーバーが作る架空の箱（src/lib/works/dev-files.ts）
  const others = [
    { driveFileId: "seed-3", name: "サンプルのクリップ", category: "サンプル", type: "stl", printed: true },
    { driveFileId: "seed-4", name: "サンプルの部品", category: "", type: "sldprt", printed: false },
  ];
  for (const { driveFileId, name, category, type, printed } of others) {
    if (await prisma.workFile.findUnique({ where: { driveFileId } })) continue;
    await prisma.work.create({
      data: {
        name,
        category,
        printed,
        files: {
          create: {
            driveFileId,
            path: `${category ? `${category}/` : ""}${name}.${type}`,
            type,
            size: 1024,
            modifiedAt: new Date("2026-01-01"),
            sliced: false,
          },
        },
      },
    });
  }

  // スライスの確認用（架空）。クリップのSTLに、結果のある依頼を1件置く（中身は開発サーバーが返す架空の3MF）
  const md5 = (data) => createHash("md5").update(data).digest("hex");
  const clip = await prisma.workFile.update({
    where: { driveFileId: "seed-3" },
    data: { md5: md5(sampleStl()), size: sampleStl().length },
  });
  const slice = {
    status: "done",
    support: false,
    copies: 1,
    orient: false,
    material: "PLA",
    sourceMd5: clip.md5,
    driveFileId: "seed-slice",
    md5: md5(sample3mf()),
    usedG: 3.2,
    minutes: 10,
    bedTemp: 65,
    layerHeight: 0.2,
    requestedAt: new Date("2026-01-02"),
  };
  await prisma.slice.upsert({ where: { fileId: clip.id }, create: { fileId: clip.id, ...slice }, update: slice });

  // 作成日の並びと部品セットの確認用（架空）。クリップと部品を1組にする
  const createdAt = { "seed-1": "2026-07-01", "seed-2": "2026-08-10", "seed-3": "2026-09-20", "seed-4": "2026-09-20" };
  for (const [driveFileId, date] of Object.entries(createdAt)) {
    const driveCreatedAt = new Date(`${date}T12:00:00+09:00`);
    await prisma.workFile.update({ where: { driveFileId }, data: { driveCreatedAt } });
  }
  await prisma.work.updateMany({
    where: { files: { some: { driveFileId: { in: ["seed-3", "seed-4"] } } } },
    data: { setKey: 1 },
  });

  // 仕分けの確認用（架空）。組立は未整理のまま残し、部品（seed-4）を消す予定にして注意を出す
  const sorted = [
    { driveFileId: "seed-8", name: "サンプルの組立", path: "サンプルの組立.sldasm", type: "sldasm", present: true, keep: null },
    { driveFileId: "seed-6", name: "サンプルの古いフック", path: "サンプル/サンプルの古いフック.stl", type: "stl", present: false, keep: "discard" },
    { driveFileId: "seed-7", name: "サンプルの台", path: "サンプル/サンプルの台.stl", type: "stl", present: true, keep: "shelved" },
  ];
  for (const { name, keep, ...file } of sorted) {
    if (await prisma.workFile.findUnique({ where: { driveFileId: file.driveFileId } })) continue;
    const category = file.path.includes("/") ? "サンプル" : "";
    const data = { ...file, size: 1024, modifiedAt: new Date("2026-01-01"), sliced: false };
    await prisma.work.create({ data: { name, category, keep, files: { create: data } } });
  }
  await prisma.work.updateMany({ where: { files: { some: { driveFileId: "seed-4" } } }, data: { keep: "discard" } });

  // 下の階層のフォルダ表示の確認用（架空）
  const nested = { driveFileId: "seed-9", path: "サンプル/サンプルの小物/ふた/サンプルのふた.stl", type: "stl" };
  if (!(await prisma.workFile.findUnique({ where: { driveFileId: nested.driveFileId } }))) {
    const data = { ...nested, size: 1024, modifiedAt: new Date("2026-01-01"), sliced: false };
    await prisma.work.create({ data: { name: "サンプルのふた", category: "サンプル", files: { create: data } } });
  }

  // 画面確認用のフィラメント（架空）。使用中・計量あり・残りわずか・使い切りの4つの状態を置く
  const spools = [
    { id: "seed-white", name: "サンプル PLA (ホワイト)", material: "PLA", color: "#F4F4F2", tareG: 152 },
    { id: "seed-black", name: "サンプル PETG (ブラック)", material: "PETG", color: "#2B2B2B", tareG: null },
    { id: "seed-red", name: "サンプル PLA (レッド)", material: "PLA", color: "#D64545", tareG: 200, netG: 500 },
    { id: "seed-done", name: "サンプル TPU", material: "TPU", color: null, tareG: null, archived: true },
  ];
  for (const spool of spools) {
    const data = { netG: 1000, archived: false, memo: "", ...spool };
    await prisma.filamentSpool.upsert({ where: { id: spool.id }, create: data, update: data });
  }
  const recordedAt = "2026-09-14T10:00:00+09:00";
  for (const [spoolId, grossG] of [["seed-white", 611], ["seed-red", 240]]) {
    const data = { spoolId, id: "seed-w", date: "2026-09-14", grossG, recordedAt };
    await prisma.filamentWeighing.upsert({
      where: { spoolId_id: { spoolId, id: "seed-w" } },
      create: data,
      update: data,
    });
  }
  const usage = {
    spoolId: "seed-white",
    id: "seed-u",
    date: "2026-09-18",
    grams: 26.4,
    note: "テスト造形",
    recordedAt: "2026-09-18T20:00:00+09:00",
    source: "manual",
  };
  await prisma.filamentUsage.upsert({
    where: { spoolId_id: { spoolId: usage.spoolId, id: usage.id } },
    create: usage,
    update: usage,
  });
  await prisma.appSetting.upsert({
    where: { key: "filament_active_spool" },
    create: { key: "filament_active_spool", value: "seed-white" },
    update: { value: "seed-white" },
  });
  // 作品一覧と設定に出す、直前の取り込み結果（架空）
  const lastImport = JSON.stringify({ ok: true, at: new Date().toISOString(), added: 2, changed: 1, missing: 0 });
  await prisma.appSetting.upsert({
    where: { key: "drive_import" },
    create: { key: "drive_import", value: lastImport },
    update: { value: lastImport },
  });
  // 画面確認用の印刷の記録と最新の状態（架空）。状態は投入から180秒で「不明」の表示に変わる
  const ago = (minutes) => new Date(Date.now() - minutes * 60_000);
  const jst = (date) => `${new Date(date.getTime() + 9 * 3_600_000).toISOString().slice(0, 19)}+09:00`;
  const prints = [
    { id: 1, jobName: "サンプル 箱のふた", status: "unknown", startedAt: ago(2880), progress: 12 },
    { id: 2, jobName: "サンプル フック", status: "stopped", startedAt: ago(1500), endedAt: ago(1474), progress: 42 },
    { id: 3, jobName: "サンプル スタンド", status: "finished", startedAt: ago(300), endedAt: ago(212), progress: 100 },
    { id: 4, jobName: "サンプル ケーブルクリップ", status: "printing", startedAt: ago(55), progress: 42 },
  ];
  // id:3（完了）だけをファイルへ結び付け、ほかは「ファイルを選ぶ」の確認に残す
  const linked = await prisma.workFile.findUniqueOrThrow({ where: { driveFileId: "seed-2" } });
  for (const print of prints) {
    const data = { ...print, fileId: print.id === 3 ? linked.id : null };
    await prisma.print.upsert({ where: { id: print.id }, create: data, update: data });
  }
  // 手で登録した過去の印刷と、実物の写真（架空。中身は1色の小さなJPEG）
  const day = new Date("2026-08-15T12:00:00+09:00");
  const manual = {
    jobName: "サンプルの箱",
    status: "finished",
    startedAt: day,
    endedAt: day,
    manual: true,
    fileId: linked.id,
    outcome: "success",
  };
  await prisma.print.upsert({ where: { id: 5 }, create: { id: 5, ...manual }, update: manual });
  const photo = Buffer.from(SAMPLE_JPEG, "base64");
  await prisma.printPhoto.deleteMany({ where: { printId: 5 } });
  await prisma.printPhoto.create({ data: { printId: 5, data: photo, size: photo.length } });
  // 出来を記録済みの例（架空）。2件目と3件目は未記入のまま残す
  await prisma.print.update({
    where: { id: 1 },
    data: { outcome: "flawed", resultMemo: "底面が少し反った。次はブリムを付ける" },
  });
  const snapshot = {
    state: "printing",
    rawState: "RUNNING",
    job: {
      name: "サンプル ケーブルクリップ",
      progressPercent: 42,
      layer: 63,
      totalLayers: 150,
      remainingMinutes: 78,
      estimatedFinishAt: jst(ago(-78)),
      filament: { jobKey: "seed", name: "サンプル ケーブルクリップ", totalGrams: 24.4, filaments: [] },
      printKey: "0".repeat(32),
    },
    nozzle: { temperature: 219.8, target: 220 },
    bed: { temperature: 55, target: 55 },
    speed: { level: 2, mode: "standard" },
    ams: { connected: false, units: [], activeSource: "external", activeSlot: null, externalSpool: null },
    errors: { printError: null, hms: [] },
  };
  const value = JSON.stringify({
    receivedAt: jst(new Date()),
    connected: true,
    lastMessageAt: jst(new Date()),
    gap: false,
    snapshot,
    acknowledged: false,
  });
  await prisma.appSetting.upsert({
    where: { key: "printer_state" },
    create: { key: "printer_state", value },
    update: { value },
  });
  console.log("ダミーデータを投入しました。");
} finally {
  await prisma.$disconnect();
}
