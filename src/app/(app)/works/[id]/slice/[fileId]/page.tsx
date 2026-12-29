import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { sliceStore } from "@/lib/slice/server";
import { isSliceable, slicePhase, slicerState } from "@/lib/slice/slice";
import { AutoRefresh } from "../../../../printer/auto-refresh";
import { LinkPending } from "../../../../link-pending";
import { SlicerStatus } from "../../../../slicer-status";
import { SliceForm } from "./slice-form";
import { SliceProgress } from "./slice-progress";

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
  const slicer = phase === "waiting" ? slicerState(await sliceStore.slicer(now), now) : null;
  const working = phase === "waiting" || phase === "slicing";

  return (
    <div className="max-w-xl">
      {/* 進んでいないあいだも、スライサーの状態が古いままにならないように読み直す */}
      <AutoRefresh seconds={working ? 5 : 30} />
      <p className="mb-2 text-sm">
        <Link href={`/works/${workId}`} className="text-slate-600 hover:underline">
          ‹ {file.work.name}
          <LinkPending />
        </Link>
      </p>
      <h1 className="text-xl font-bold">スライス</h1>
      <p className="mt-1 font-mono text-sm break-all">{file.path.split("/").at(-1)}</p>
      <div className="mt-3 space-y-3">
        <SlicerStatus now={now} />
        {slice && phase && (
          <SliceProgress slice={slice} phase={phase} type={file.type} now={now}>
            {phase === "waiting" && slicer === "stopped" && (
              <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">
                依頼は届いていますが、subpcで受け取るプログラムが動いていません。subpcの電源と{" "}
                <code>sekiso-slicer.service</code> を確かめてください。動き出すと、この依頼から始まります。
              </p>
            )}
            {phase === "slicing" && <p className="text-xs text-slate-600">この画面を閉じても続きます。</p>}
            {(phase === "failed" || phase === "lost") && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-800">
                {phase === "lost" ? "subpcから結果が返ってきませんでした。もう一度やり直してください" : slice.message}
              </p>
            )}
            {phase === "stale" && (
              <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">
                前の結果では印刷できないので、スライスし直してください。
              </p>
            )}
            {phase === "done" && (
              <Link
                href={`/works/${workId}/print/${file.id}`}
                className="flex h-12 items-center justify-center rounded-lg bg-teal-700 text-base font-bold text-white"
              >
                印刷の確認へ
                <LinkPending />
              </Link>
            )}
          </SliceProgress>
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
