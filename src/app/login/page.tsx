import { isDevLoginEnabled } from "@/lib/dev-login";
import { safeNextPath } from "@/lib/request-origin";

const ERROR_MESSAGES: Record<string, string> = {
  signin_failed: "ログインできませんでした。もう一度お試しください。",
  not_allowed: "このGoogleアカウントでは利用できません。",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { error, next } = await searchParams;
  const message = typeof error === "string" ? ERROR_MESSAGES[error] : undefined;
  const nextQuery = `?next=${encodeURIComponent(safeNextPath(typeof next === "string" ? next : null))}`;

  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- 静的なSVGで、最適化の対象が無い */}
        <img src="/sekiso-icon.svg" alt="" width={80} height={80} className="mx-auto" />
        <h1 className="mt-3 text-2xl font-bold">sekiso</h1>
        <p className="mt-2 text-sm text-slate-600">3Dプリントの作品とフィラメントの記録</p>
        {message && (
          <p role="alert" className="mt-6 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">
            {message}
          </p>
        )}
        {/* 素のリンクにする。クライアント側で始めると、ハイドレーションが済むまで反応しない。 */}
        <a
          href={`/auth/signin${nextQuery}`}
          className="mt-6 block rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-700"
        >
          Googleでログイン
        </a>
        {isDevLoginEnabled() && (
          <form action={`/api/dev/login${nextQuery}`} method="post">
            <button
              type="submit"
              className="mt-3 w-full rounded-lg border border-slate-300 px-4 py-3 text-sm hover:bg-slate-50"
            >
              開発用ダミーユーザーでログイン
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
