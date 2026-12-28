// 開発・CI用のダミーデータを投入する。何度実行しても結果は同じ。
// 業務テーブルを足したIssueで、画面の確認に要るデータをここへ足していく。
import { PrismaClient } from "@prisma/client";

// 接続先がローカルのときだけ動かす。本番DBへ流さないための最後の砦。
const host = new URL(process.env.DATABASE_URL ?? "mysql://unset").hostname;
if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(host)) {
  console.error(`ダミーデータの投入を中止しました（接続先: ${host}）。ローカルのDBにだけ実行できます。`);
  process.exit(1);
}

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
  console.log("ダミーデータを投入しました。");
} finally {
  await prisma.$disconnect();
}
