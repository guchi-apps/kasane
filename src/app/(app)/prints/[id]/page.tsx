import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { filamentStore } from "@/lib/filament/server";
import { PrintSummary } from "../../printer/print-list";
import { Fits } from "./fits";
import { Photos } from "./photos";
import { ResultForm } from "./result-form";
import { LinkPending } from "../../link-pending";
import { formatDay } from "../../printer/format";
import { ManualPrint } from "./manual-print";

export const metadata: Metadata = { title: "印刷の記録 | sekiso" };

export default async function PrintPage({ params }: PageProps<"/prints/[id]">) {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  const id = Number((await params).id);
  if (!Number.isSafeInteger(id)) notFound();
  const [print, partners, document] = await Promise.all([
    prisma.print.findUnique({
      where: { id },
      include: {
        file: { select: { path: true, workId: true, work: { select: { name: true } } } },
        fits: { orderBy: { id: "asc" } },
        photos: { select: { id: true }, orderBy: { id: "asc" } },
      },
    }),
    prisma.printFit.findMany({ distinct: ["partner"], select: { partner: true }, orderBy: { partner: "asc" } }),
    filamentStore.read(),
  ]);
  if (!print) notFound();
  const usageKeys = new Set(document.spools.flatMap((item) => item.usages.flatMap((usage) => usage.jobKey ?? [])));

  return (
    <>
      <p className="mb-2 text-sm">
        {/* 手で登録した記録はホームに出ないので、作品へ戻す */}
        <Link
          href={print.manual && print.file ? `/works/${print.file.workId}` : "/"}
          className="text-slate-600 hover:underline"
        >
          ‹ {print.manual && print.file ? print.file.work.name : "ホーム"}
          <LinkPending />
        </Link>
      </p>
      <h1 className="sr-only">印刷の記録</h1>
      <div className="grid items-start gap-4 md:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <PrintSummary print={print} usageKeys={usageKeys} now={new Date()} />
            {print.file && (
              <p className="mt-1 text-xs">
                <Link href={`/works/${print.file.workId}`} className="break-all underline">
                  {print.file.work.name} / {print.file.path.split("/").at(-1)}
                  <LinkPending />
                </Link>
              </p>
            )}
          </div>
          <ResultForm printId={id} outcome={print.outcome} memo={print.resultMemo ?? ""} manual={print.manual} />
          {print.manual && (
            <ManualPrint printId={id} date={print.undated ? "" : formatDay(print.startedAt)} today={formatDay(new Date())} />
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <Photos printId={id} photoIds={print.photos.map((photo) => photo.id)} />
          <Fits
            printId={id}
            fits={print.fits.map(({ id, partner, designMm, clearanceMm, verdict }) => ({
              id,
              partner,
              designMm,
              clearanceMm,
              verdict,
            }))}
            partners={partners.map((item) => item.partner)}
          />
        </div>
      </div>
    </>
  );
}
