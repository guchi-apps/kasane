import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { filamentStore } from "@/lib/filament/server";
import { printerFileName } from "@/lib/printer/command";
import {
  formatSize,
  isThumbnailCurrent,
  NO_CATEGORY,
  pickThumbnailSource,
  pickViewFile,
  sortFiles,
  sourceKeyOf,
  VIEWABLE_TYPES,
} from "@/lib/works/catalog";
import { UNDATED_LABEL } from "@/lib/results/results";
import { PrintHistory } from "./print-history";
import { WorkView } from "./work-view";
import { WorksListLink } from "../list-link";
import { formatDay } from "../../printer/format";

export const metadata: Metadata = { title: "作品 | sekiso" };

const DATE = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", dateStyle: "short" });

export default async function WorkPage({ params }: PageProps<"/works/[id]">) {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  const id = Number((await params).id);
  if (!Number.isSafeInteger(id)) notFound();
  const [work, others, prints, document] = await Promise.all([
    prisma.work.findUnique({
      where: { id },
      include: { files: true, thumbnail: true },
    }),
    prisma.work.findMany({
      where: { id: { not: id } },
      select: { id: true, name: true, category: true, _count: { select: { files: true } } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    prisma.print.findMany({
      where: { file: { workId: id } },
      include: {
        file: { select: { path: true, version: true } },
        fits: { orderBy: { id: "asc" } },
        photos: { select: { id: true }, orderBy: { id: "asc" } },
      },
    }),
    filamentStore.read(),
  ]);
  if (!work) notFound();
  // 手で登録した過去の印刷があるので、登録順ではなく印刷日で並べる
  const printedAt = (print: (typeof prints)[number]) => print.endedAt ?? print.startedAt;
  // 日付の指定が無い記録は、いつ刷ったか分からないので最後に置く
  prints.sort(
    (a, b) => Number(a.undated) - Number(b.undated) || printedAt(b).getTime() - printedAt(a).getTime() || b.id - a.id,
  );
  const lastFinished = prints.find((print) => print.status === "finished" && !print.undated);
  const photos = prints.flatMap((print) =>
    print.photos.map((photo) => ({
      id: photo.id,
      printId: print.id,
      caption: [print.undated ? UNDATED_LABEL : formatDay(printedAt(print)), print.file?.version].filter(Boolean).join("・"),
    })),
  );
  const usageKeys = new Set(document.spools.flatMap((item) => item.usages.flatMap((usage) => usage.jobKey ?? [])));

  const files = sortFiles(work.files).map((file) => ({
    id: file.id,
    name: file.path.split("/").at(-1) ?? file.path,
    type: file.type,
    size: Number(file.size),
    present: file.present,
    printable: file.present && file.sliced === true && printerFileName(file.path) !== null,
    detail: [
      file.version,
      formatSize(Number(file.size)),
      DATE.format(file.modifiedAt),
      file.sliced ? "スライス済み" : null,
    ]
      .filter(Boolean)
      .join("・"),
  }));
  const viewable = work.files.filter((file) => VIEWABLE_TYPES.includes(file.type));
  const source = pickThumbnailSource(work.files);
  const viewFile = pickViewFile(viewable);
  // 描いたファイルの印を付ける。サーバーは、今の表示ファイルと違う画像を受け取らない
  const thumbnailUrl =
    source && viewFile && !isThumbnailCurrent(source, viewFile, work.thumbnail)
      ? `/api/works/${id}/thumbnail?file=${encodeURIComponent(sourceKeyOf(viewFile))}`
      : null;
  const { name, category, purpose, dimensions, buildsUrl, memo, printed } = work;

  return (
    <>
      <p className="mb-2 text-sm">
        <WorksListLink />
      </p>
      <WorkView
        workId={id}
        work={{ name, category, purpose, dimensions, buildsUrl, memo, printed }}
        files={files}
        initialFileId={viewFile?.id ?? null}
        thumbnailUrl={thumbnailUrl}
        categories={[...new Set([category, ...others.map((other) => other.category)].filter(Boolean))].sort()}
        others={others.map((other) => ({
          id: other.id,
          label: `${other.name}（${other.category || NO_CATEGORY}・ファイル${other._count.files}件）`,
        }))}
        photos={photos}
        lastPrinted={lastFinished ? formatDay(printedAt(lastFinished)) : null}
        today={formatDay(new Date())}
      />
      <PrintHistory prints={prints} usageKeys={usageKeys} />
    </>
  );
}
