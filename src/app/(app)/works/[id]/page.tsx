import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { filamentStore } from "@/lib/filament/server";
import { isSliceable, slicePhase } from "@/lib/slice/slice";
import { printSource } from "@/lib/slice/target";
import {
  createdAtOf,
  formatSize,
  isPrinted,
  isThumbnailCurrent,
  NO_CATEGORY,
  pickThumbnailSource,
  pickViewFile,
  sortFiles,
  sourceKeyOf,
  summarizeFiles,
  thumbnailUrlOf,
  VIEWABLE_TYPES,
} from "@/lib/works/catalog";
import { formatDate } from "@/lib/filament/format";
import { isHidden, keepOf } from "@/lib/works/keep";
import { UNDATED_LABEL } from "@/lib/results/results";
import { PrintHistory } from "./print-history";
import { WorkView } from "./work-view";
import { AutoRefresh } from "../../printer/auto-refresh";
import { WorksListLink } from "../list-link";
import { formatDay } from "../../printer/format";

export const metadata: Metadata = { title: "作品 | sekiso" };

const DATE_TIME = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Tokyo",
  dateStyle: "short",
  timeStyle: "short",
});

export default async function WorkPage({ params }: PageProps<"/works/[id]">) {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  const id = Number((await params).id);
  if (!Number.isSafeInteger(id)) notFound();
  const [work, others, prints, document] = await Promise.all([
    prisma.work.findUnique({
      where: { id },
      include: { files: { include: { slice: true } }, thumbnail: true },
    }),
    prisma.work.findMany({
      where: { id: { not: id } },
      include: {
        files: { include: { prints: { where: { status: "finished" }, select: { startedAt: true, endedAt: true, undated: true } } } },
        thumbnail: { select: { updatedAt: true } },
      },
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

  const now = new Date();
  const files = sortFiles(work.files).map((file) => {
    const created = DATE_TIME.format(createdAtOf(file));
    const updated = DATE_TIME.format(file.modifiedAt);
    const source = file.present ? printSource(file) : null;
    return {
      id: file.id,
      name: file.path.split("/").at(-1) ?? file.path,
      type: file.type,
      size: Number(file.size),
      present: file.present,
      // スライス済みのファイルか、sekisoでスライスした最新の結果があるもの
      printable: source !== null && (source.slice !== null || file.sliced === true),
      sliceable: file.present && isSliceable(file),
      slicePhase: file.present && isSliceable(file) && file.slice ? slicePhase(file.slice, file.md5, now) : null,
      detail: [
        `作成 ${created}`,
        // 上書き保存では作成日が変わらないので、日が違えば更新日も出す
        updated.slice(0, 10) !== created.slice(0, 10) ? `更新 ${updated}` : null,
        file.version,
        formatSize(Number(file.size)),
        file.sliced ? "スライス済み" : null,
        source?.slice ? "スライス結果あり" : null,
      ]
        .filter(Boolean)
        .join("・"),
    };
  });
  const slicing = files.some((file) => file.slicePhase === "waiting" || file.slicePhase === "slicing");
  const today = formatDay(now);
  // セットの欄に出す形。候補は作成日の新しい順（いま作った部品を先頭にする）
  const toPart = (item: (typeof others)[number], finished: number) => {
    const { createdAt } = summarizeFiles(item.files);
    return {
      id: item.id,
      name: item.name,
      category: item.category || NO_CATEGORY,
      thumbnail: thumbnailUrlOf(item.id, item.files, item.thumbnail),
      createdAt: createdAt?.getTime() ?? 0,
      created: createdAt && formatDate(formatDay(createdAt), today),
      printed: isPrinted(item.printed, finished),
    };
  };
  const partOf = (item: (typeof others)[number]) => toPart(item, summarizeFiles(item.files).printCount);
  const finishedCount = prints.filter((print) => print.status === "finished").length;
  const parts =
    work.setKey === null
      ? []
      : [
          toPart({ ...work, files: work.files.map((file) => ({ ...file, prints: [] })) }, finishedCount),
          ...others.filter((other) => other.setKey === work.setKey).map(partOf),
        ].sort((a, b) => a.id - b.id);
  // 別のセットの作品は、この作品がまだセットに入っていないときだけ選べる（そのセットに加わる）
  const candidates = others
    .filter((other) => other.setKey === null || work.setKey === null)
    .filter((other) => !isHidden(keepOf(other.keep)))
    .map(partOf)
    .sort((a, b) => b.createdAt - a.createdAt || a.id - b.id);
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
      {slicing && <AutoRefresh seconds={10} />}
      <p className="mb-2 text-sm">
        <WorksListLink />
      </p>
      <WorkView
        workId={id}
        work={{ name, category, purpose, dimensions, buildsUrl, memo, printed }}
        keep={keepOf(work.keep)}
        files={files}
        initialFileId={viewFile?.id ?? null}
        thumbnailUrl={thumbnailUrl}
        categories={[...new Set([category, ...others.map((other) => other.category)].filter(Boolean))].sort()}
        others={others.map((other) => ({
          id: other.id,
          label: `${other.name}（${other.category || NO_CATEGORY}・ファイル${other.files.length}件）`,
        }))}
        photos={photos}
        printed={isPrinted(printed, finishedCount)}
        lastPrinted={lastFinished ? formatDay(printedAt(lastFinished)) : null}
        today={today}
        parts={parts}
        candidates={candidates}
      />
      <PrintHistory prints={prints} usageKeys={usageKeys} />
    </>
  );
}
