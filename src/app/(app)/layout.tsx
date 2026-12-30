import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { NativePushSync } from "./native-push-sync";
import { Brand, TabBar } from "./tab-bar";

// ログイン後の画面は利用者とDBに依存する。指定しないと、ビルド時の事前描画でページがDBを読みに行く。
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const current = await getCurrentUser();
  if (current.status === "unauthenticated") redirect("/login");

  if (current.status === "unavailable") {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <h1 className="text-lg font-bold">ログイン状態を確認できません</h1>
        <p className="mt-2 text-sm text-slate-600">
          通信が不安定な可能性があります。少し待ってから、画面を読み込み直してください。
        </p>
      </main>
    );
  }

  return (
    <>
      {/* 広い画面では、上に浮いたメニュー（tab-bar.tsx）がアプリ名も持つ */}
      <header className="px-4 pt-[calc(1rem+env(safe-area-inset-top))] sm:hidden">
        <Brand />
      </header>
      <main className="mx-auto max-w-5xl px-4 pt-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:pt-[calc(6rem+env(safe-area-inset-top))] sm:pb-10">
        {children}
      </main>
      <TabBar />
      <NativePushSync />
    </>
  );
}
