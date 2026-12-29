import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatMm, groupFits } from "@/lib/results/results";
import { VerdictTag } from "./verdict-tag";
import { IntentLink } from "../link-pending";

export const metadata: Metadata = { title: "はめ合い | sekiso" };

export default async function FitsPage() {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  const groups = groupFits(
    await prisma.printFit.findMany({
      include: { print: { select: { id: true, jobName: true, spoolName: true } } },
      orderBy: { id: "asc" },
    }),
  );

  return (
    <>
      <h1 className="text-xl font-bold">はめ合い</h1>
      <p className="mt-1 text-sm text-slate-600">
        {groups.length > 0
          ? "相手ごとに、片側の隙間が小さい順に並べます。"
          : "はめ合いの結果はまだありません。印刷の記録から追加できます。"}
      </p>
      <div className="mt-4 grid items-start gap-4 md:grid-cols-2">
        {groups.map(({ partner, just, fits }) => (
          <section key={partner} className="min-w-0 rounded-lg border border-slate-200 bg-white p-4">
            <h2 className="font-bold break-words">{partner}</h2>
            <p className="text-sm">
              {just.length > 0 ? (
                <>
                  ちょうどだった隙間 <b className="tabular-nums">{just.map(formatMm).join("・")} mm</b>
                </>
              ) : (
                <span className="text-slate-600">「ちょうど」はまだありません</span>
              )}
            </p>
            <ul className="mt-1 divide-y divide-slate-100">
              {fits.map((fit) => (
                <li key={fit.id}>
                  <IntentLink href={`/prints/${fit.print.id}`} place="cover" className="relative flex items-center gap-2 py-2 hover:bg-slate-50">
                    <span className="w-24 shrink-0 tabular-nums">
                      <b className="text-sm">{formatMm(fit.clearanceMm)} mm</b>
                      <span className="block text-xs text-slate-600">設計 {formatMm(fit.designMm)}</span>
                    </span>
                    <VerdictTag verdict={fit.verdict} />
                    <span className="min-w-0 flex-1 text-right text-xs break-words text-slate-600">
                      {fit.print.jobName}
                      {fit.print.spoolName && <span className="block">{fit.print.spoolName}</span>}
                    </span>
                  </IntentLink>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
