import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { ImportForm } from "./import-form";
import { LinkPending } from "../../link-pending";

export const metadata: Metadata = { title: "フィラメントの取り込み | sekiso" };

export default async function FilamentImportPage() {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-sm">
        <Link href="/filament" className="text-slate-600 underline">
          ← フィラメント
          <LinkPending />
        </Link>
      </p>
      <h1 className="mt-2 text-xl font-bold">クラシオのデータを取り込む</h1>
      <p className="mt-2 text-sm text-slate-600">
        何度取り込んでも重複しません。取り込むスプールはファイルの内容に置き換わり、
        この画面で足した使用量や計量は消えます。ファイルに無いスプールは変わりません。
      </p>
      <ImportForm />
    </div>
  );
}
