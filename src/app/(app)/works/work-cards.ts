// 作品のカードに出す値。作品の一覧と整理の画面で使う。
import { prisma } from "@/lib/db";
import { formatDate } from "@/lib/filament/format";
import {
  isPrinted,
  MAX_LIST_DRAW_BYTES,
  needsRedraw,
  pickThumbnailSource,
  pickViewFile,
  sourceKeyOf,
  summarizeFiles,
  thumbnailUrlOf,
} from "@/lib/works/catalog";
import { foldersOf } from "@/lib/works/folders";
import { isHidden, keepOf } from "@/lib/works/keep";
import { formatDay } from "../printer/format";
import type { WorkCard } from "./works-list";

// サムネイル本体は読まない。画像のURLに元ファイルと保存時刻の印を付けて、変わったら取り直させる
export function findWorks() {
  return prisma.work.findMany({
    include: {
      files: { include: { prints: { where: { status: "finished" }, select: { startedAt: true, endedAt: true, undated: true } } } },
      thumbnail: { select: { updatedAt: true, sourceKey: true } },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
  });
}

export type Works = Awaited<ReturnType<typeof findWorks>>;

export function workCards(works: Works, now: Date): WorkCard[] {
  const today = formatDay(now);
  const day = (date: Date | null) => date && formatDate(formatDay(date), today);
  const summaries = works.map((work) => ({ work, summary: summarizeFiles(work.files) }));
  // 「最新」は、いちばん新しい作成日と同じ日に作られたファイルを持つ作品すべて。隠している作品は数えない
  const newest = summaries
    .filter(({ work }) => !isHidden(keepOf(work.keep)))
    .flatMap(({ summary }) => (summary.createdAt ? formatDay(summary.createdAt) : []))
    .sort()
    .at(-1);
  const members = new Map<number, number>();
  for (const { setKey } of works) if (setKey !== null) members.set(setKey, (members.get(setKey) ?? 0) + 1);
  return summaries.map(({ work, summary }) => {
    const source = pickThumbnailSource(work.files);
    const { id, name, category, purpose, memo, printed } = work;
    const drawn = pickViewFile(work.files);
    const draw =
      source && drawn && Number(drawn.size) <= MAX_LIST_DRAW_BYTES
        ? {
            workId: id,
            fileId: drawn.id,
            type: drawn.type,
            fileKey: sourceKeyOf(drawn),
            redraw: needsRedraw(source, drawn, work.thumbnail?.sourceKey ?? null),
          }
        : null;
    const { createdAt, lastPrintedAt, printCount, updatedAt } = summary;
    return {
      draw,
      id,
      name,
      keep: keepOf(work.keep),
      category,
      folders: foldersOf(category, work.files),
      purpose,
      memo,
      printed: isPrinted(printed, printCount),
      lastPrinted: day(lastPrintedAt),
      printCount,
      updated: day(updatedAt),
      createdAt: createdAt?.getTime() ?? null,
      created: day(createdAt),
      newest: createdAt !== null && formatDay(createdAt) === newest,
      setSize: work.setKey === null ? 0 : (members.get(work.setKey) ?? 0),
      thumbnail: thumbnailUrlOf(id, work.files, work.thumbnail),
    };
  });
}
