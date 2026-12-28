import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

// 作品一覧（#4）ができるまでの仮のトップ画面。初回デプロイでDBまで届いているかを見られるように、
// 接続状態だけを出す。
async function isDatabaseReady(): Promise<boolean> {
  try {
    await prisma.appSetting.count();
    return true;
  } catch (error) {
    console.error("データベースを読めません", error);
    return false;
  }
}

export default async function HomePage() {
  // 表示の出し分けはレイアウトが受け持つ。ここではデータを読ませないことだけを担う。
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  const ready = await isDatabaseReady();

  return (
    <>
      <h1 className="text-xl font-bold">作品</h1>
      <p className="mt-2 text-sm text-slate-600">作品の一覧は準備中です。</p>
      <p className="mt-6 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm">
        データベース: {ready ? "接続できています" : "接続できません"}
      </p>
    </>
  );
}
