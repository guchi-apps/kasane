import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { buildViews, round1 } from "@/lib/filament/calc";
import { formatExactGrams, formatGrams } from "@/lib/filament/format";
import { filamentStore } from "@/lib/filament/server";
import { printerFileName } from "@/lib/printer/command";
import { commandStore, printerStore } from "@/lib/printer/server";
import { buildView } from "@/lib/printer/state";
import { loadPrintInfo } from "@/lib/works/load-print-info";
import { PrintInfoError } from "@/lib/works/print-info";
import { AutoRefresh } from "../../../../printer/auto-refresh";
import { formatAge, formatMinutes } from "../../../../printer/format";
import { LinkPending } from "../../../../link-pending";
import { PrintForm } from "./print-form";

export const metadata: Metadata = { title: "印刷の確認 | sekiso" };

const PANEL = "rounded-lg border border-slate-200 bg-white p-4";
const LIST = "grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm";

export default async function PrintConfirmPage({ params }: PageProps<"/works/[id]/print/[fileId]">) {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  const { id, fileId } = await params;
  const workId = Number(id);
  const fileNumber = Number(fileId);
  if (!Number.isSafeInteger(workId) || !Number.isSafeInteger(fileNumber)) notFound();
  const file = await prisma.workFile.findFirst({
    where: { id: fileNumber, workId, present: true },
    include: { work: { select: { name: true } } },
  });
  const name = file && printerFileName(file.path);
  if (!file || !name) notFound();

  const info = await loadPrintInfo(file).catch((error: unknown) => {
    if (error instanceof PrintInfoError) return error.message;
    throw error;
  });
  const back = (
    <p className="mb-2 text-sm">
      <Link href={`/works/${workId}`} className="text-slate-600 hover:underline">
        ‹ {file.work.name}
        <LinkPending />
      </Link>
    </p>
  );
  if (typeof info === "string") {
    return (
      <>
        {back}
        <h1 className="text-xl font-bold">このファイルは印刷できません</h1>
        <p className="mt-2 text-sm">{info}</p>
      </>
    );
  }

  const [record, document, blocker, lastPrint] = await Promise.all([
    printerStore.read(),
    filamentStore.read(),
    commandStore.startBlocker(info.filamentType, new Date()),
    commandStore.lastPrintId(),
  ]);
  const view = buildView(record, new Date());
  const spool = buildViews(document).find((item) => item.active);
  const after = spool ? round1(spool.remainingG - info.usedG) : null;

  return (
    <>
      <AutoRefresh seconds={15} />
      {back}
      <h1 className="text-xl font-bold">印刷の確認</h1>
      <div className="mt-3 grid items-start gap-4 md:grid-cols-2">
        <section className={`${PANEL} min-w-0`}>
          {info.image && (
            // eslint-disable-next-line @next/next/no-img-element -- ファイルから取り出した画像（data URL）
            <img src={info.image} alt="プレートの画像" className="mb-3 h-40 w-full rounded-lg bg-slate-100 object-contain" />
          )}
          <dl className={LIST}>
            <dt className="text-slate-600">ファイル</dt>
            <dd className="font-mono break-all">{file.path.split("/").at(-1)}</dd>
            <dt className="text-slate-600">予定時間</dt>
            <dd>{info.minutes === null ? "—" : `約${formatMinutes(info.minutes)}`}</dd>
            <dt className="text-slate-600">使用量</dt>
            <dd>
              {formatExactGrams(info.usedG)} g（{info.filamentType}・1色）
            </dd>
          </dl>
        </section>
        <div className="min-w-0 space-y-3">
          <dl className={`${PANEL} ${LIST}`}>
            <dt className="text-slate-600">プリンター</dt>
            <dd>
              <strong className={view.printer && !blocker ? "text-emerald-700" : ""}>
                {view.printer ? (blocker ? "確認が必要" : "開始できます") : "状態が分かりません"}
              </strong>
              {view.ageSeconds !== null && `・最終受信 ${formatAge(view.ageSeconds)}`}
            </dd>
            <dt className="text-slate-600">スプール</dt>
            <dd className="break-words">{spool ? `${spool.name}（${spool.material}）` : "選ばれていません"}</dd>
            <dt className="text-slate-600">残量</dt>
            <dd className="tabular-nums">
              {spool && after !== null ? `${formatGrams(spool.remainingG)} g → 印刷後 約${formatGrams(after)} g` : "—"}
            </dd>
          </dl>
          {after !== null && after < 0 && (
            <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
              残量が足りない見込みです。途中でフィラメントが無くなるかもしれません。
            </p>
          )}
          {/* 画面は自動で新しくなる。ファイルの中身が変わったら、フォームを作り直して確認を取り直す */}
          <PrintForm key={info.md5} fileId={file.id} md5={info.md5} lastPrint={lastPrint} blocker={blocker} />
        </div>
      </div>
    </>
  );
}
