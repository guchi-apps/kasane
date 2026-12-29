import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { buildViews, todayJst } from "@/lib/filament/calc";
import { filamentStore } from "@/lib/filament/server";
import { FilamentBoard } from "./filament-board";
import { LinkPending } from "../link-pending";

export const metadata: Metadata = { title: "フィラメント | sekiso" };

export default async function FilamentPage() {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  const spools = buildViews(await filamentStore.read());

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-xl font-bold">フィラメント</h1>
      {/* 日付の初期値と上限は、端末の時計ではなく日本時間の今日にする */}
      <FilamentBoard spools={spools} today={todayJst()} />
      <p className="mt-8 text-center text-sm">
        <Link href="/filament/import" className="text-slate-600 underline">
          クラシオのデータを取り込む
          <LinkPending />
        </Link>
      </p>
    </div>
  );
}
