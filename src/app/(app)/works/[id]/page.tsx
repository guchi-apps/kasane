import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { filamentStore } from "@/lib/filament/server";
import {
  formatSize,
  NO_CATEGORY,
  pickThumbnailSource,
  pickViewFile,
  sortFiles,
  sourceKeyOf,
  VIEWABLE_TYPES,
} from "@/lib/works/catalog";
import { PrintHistory } from "./print-history";
import { WorkView } from "./work-view";
import { LinkPending } from "../../link-pending";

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
        photos: { select: { id: true }, orderBy: { id: "asc" }, take: 1 },
      },
      orderBy: { id: "desc" },
    }),
    filamentStore.read(),
  ]);
  if (!work) notFound();
  const usageKeys = new Set(document.spools.flatMap((item) => item.usages.flatMap((usage) => usage.jobKey ?? [])));

  const files = sortFiles(work.files).map((file) => ({
    id: file.id,
    name: file.path.split("/").at(-1) ?? file.path,
    type: file.type,
    size: Number(file.size),
    present: file.present,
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
  const stored = source && work.thumbnail?.sourceKey === sourceKeyOf(source) && work.thumbnail.data.length > 0;
  const viewFile = pickViewFile(viewable);
  // 描いたファイルの印を付ける。サーバーは、今の表示ファイルと違う画像を受け取らない
  const thumbnailUrl =
    source && !stored && viewFile
      ? `/api/works/${id}/thumbnail?file=${encodeURIComponent(sourceKeyOf(viewFile))}`
      : null;
  const { name, category, purpose, dimensions, buildsUrl, memo, printed } = work;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/" className="text-slate-600 hover:underline">
          ‹ 作品一覧
          <LinkPending />
        </Link>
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
      />
      <PrintHistory prints={prints} usageKeys={usageKeys} now={new Date()} />
    </>
  );
}
