import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { LinkPending } from "./link-pending";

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
      <header className="bg-slate-900 pt-[env(safe-area-inset-top)] text-white">
        <nav className="mx-auto flex max-w-5xl items-center justify-between px-4">
          <Link href="/" className="relative py-3 text-lg font-bold">
            sekiso
            <LinkPending place="nav" />
          </Link>
          <div className="flex">
            <Link href="/fits" className="relative px-2 py-3 text-sm text-slate-200 hover:text-white">
              はめ合い
              <LinkPending place="nav" />
            </Link>
            <Link href="/filament" className="relative px-2 py-3 text-sm text-slate-200 hover:text-white">
              フィラメント
              <LinkPending place="nav" />
            </Link>
            <Link href="/settings" className="relative px-2 py-3 text-sm text-slate-200 hover:text-white">
              設定
              <LinkPending place="nav" />
            </Link>
          </div>
        </nav>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
    </>
  );
}
