import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { sliceStore } from "@/lib/slice/server";
import { LOST_MS, SLICER_QUIET_MS, isSliceable, slicePhase } from "@/lib/slice/slice";
import { AutoRefresh } from "../../../../printer/auto-refresh";
import { LinkPending } from "../../../../link-pending";
import { SliceForm } from "./slice-form";

export const metadata: Metadata = { title: "スライス | sekiso" };

export default async function SlicePage({ params }: PageProps<"/works/[id]/slice/[fileId]">) {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  const { id, fileId } = await params;
  const workId = Number(id);
  const fileNumber = Number(fileId);
  if (!Number.isSafeInteger(workId) || !Number.isSafeInteger(fileNumber)) notFound();
  const file = await prisma.workFile.findFirst({
    where: { id: fileNumber, workId, present: true },
    include: { work: { select: { name: true } }, slice: true },
  });
  if (!file || !isSliceable(file)) notFound();

  const now = new Date();
  const { slice } = file;
  const phase = slice && slicePhase(slice, file.md5, now);
  // スライス中のsubpcは次の依頼を取りに来ないので、ほかにスライス中の依頼があるときは「止まっている」と扱わない
  let quiet = false;
  if (slice && phase === "waiting" && now.getTime() - slice.requestedAt.getTime() > SLICER_QUIET_MS) {
    const [seen, busy] = await Promise.all([
      sliceStore.seenAt(),
      // 途中で止まったまま残った行（LOST_MS超え）は数えない
      prisma.slice.count({ where: { status: "running", claimedAt: { gte: new Date(now.getTime() - LOST_MS) } } }),
    ]);
    quiet = busy === 0 && (seen === null || now.getTime() - seen > SLICER_QUIET_MS);
  }
  const working = phase === "waiting" || phase === "slicing";

  return (
    <div className="max-w-xl">
      {working && <AutoRefresh seconds={5} />}
      <p className="mb-2 text-sm">
        <Link href={`/works/${workId}`} className="text-slate-600 hover:underline">
          ‹ {file.work.name}
          <LinkPending />
        </Link>
      </p>
      <h1 className="text-xl font-bold">スライス</h1>
      <p className="mt-1 font-mono text-sm break-all">{file.path.split("/").at(-1)}</p>
      <div className="mt-3 space-y-3">
        {phase === "waiting" && (
          <p role="status" className="rounded-lg bg-slate-100 px-3 py-2 text-sm">
            subpcが受け取るのを待っています…
          </p>
        )}
        {quiet && (
          <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            subpcが依頼を受け取っていません。subpcの電源と <code>sekiso-slicer.service</code> を確かめてください。
          </p>
        )}
        {phase === "slicing" && (
          <p role="status" className="rounded-lg bg-slate-100 px-3 py-2 text-sm">
            スライスしています…（この画面を閉じても続きます）
          </p>
        )}
        {(phase === "failed" || phase === "lost") && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
            {phase === "lost" ? "subpcから結果が返ってきませんでした。もう一度やり直してください" : slice?.message}
          </p>
        )}
        {phase === "stale" && (
          <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            元のファイルが変わりました。前の結果では印刷できないので、スライスし直してください。
          </p>
        )}
        {phase === "done" && (
          <Link
            href={`/works/${workId}/print/${file.id}`}
            className="flex h-12 items-center justify-center rounded-lg bg-teal-700 font-bold text-white"
          >
            印刷の確認へ
            <LinkPending />
          </Link>
        )}
        <SliceForm
          workId={workId}
          fileId={file.id}
          initial={{ support: slice?.support ?? false, copies: slice?.copies ?? 1, orient: slice?.orient ?? false }}
          again={slice !== null}
          disabled={phase === "slicing"}
        />
      </div>
    </div>
  );
}
