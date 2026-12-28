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
  console.log("ダミーデータを投入しました。");
} finally {
  await prisma.$disconnect();
}
