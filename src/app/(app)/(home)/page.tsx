import { cookies } from "next/headers";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { buildViews } from "@/lib/filament/calc";
import { formatDate } from "@/lib/filament/format";
import { filamentStore } from "@/lib/filament/server";
import { isInFlight, stoppableJob } from "@/lib/printer/command";
import { commandStore, printerStore } from "@/lib/printer/server";
import { buildView } from "@/lib/printer/state";
import { pickThumbnailSource, sortFiles, sourceKeyOf, summarizeFiles } from "@/lib/works/catalog";
import { AutoRefresh } from "../printer/auto-refresh";
import { CommandCard, isShown } from "../printer/command-cards";
import type { FileGroup } from "../printer/file-picker";
import { formatDay } from "../printer/format";
import { PrintList } from "../printer/print-list";
import { StatusCard } from "../printer/status-card";
import { Unrecorded } from "../prints/unrecorded";
import { VIEW_COOKIE } from "../works/view";
import { WorksList, type WorkCard } from "../works/works-list";

// サムネイル本体は読まない。画像のURLに元ファイルと保存時刻の印を付けて、変わったら取り直させる
function findWorks() {
  return prisma.work.findMany({
    include: {
      files: { include: { prints: { where: { status: "finished" }, select: { startedAt: true, endedAt: true, undated: true } } } },
      thumbnail: { select: { updatedAt: true } },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
  });
}

type Works = Awaited<ReturnType<typeof findWorks>>;

/** 印刷の記録に結び付けるファイルの候補。ドライブから消えたものも、過去の印刷のために選べる */
function fileGroups(works: Works): FileGroup[] {
  return works
    .filter((work) => work.files.length > 0)
    .map((work) => ({
      workId: work.id,
      workName: work.name,
      files: sortFiles(work.files).map((file) => ({
        id: file.id,
        label: `${file.path.slice(file.path.lastIndexOf("/") + 1)}${file.present ? "" : "（ドライブに無し）"}`,
      })),
    }));
}

function workCards(works: Works, now: Date): WorkCard[] {
  const today = formatDay(now);
  const day = (date: Date | null) => date && formatDate(formatDay(date), today);
  return works.map((work) => {
    const source = pickThumbnailSource(work.files);
    const version = source && `${sourceKeyOf(source)}-${work.thumbnail?.updatedAt.getTime() ?? 0}`;
    const { id, name, category, purpose, memo, printed } = work;
    const { lastPrintedAt, printCount, updatedAt } = summarizeFiles(work.files);
    return {
      id,
      name,
      category,
      purpose,
      memo,
      // 手のチェックが無くても、完了した記録があれば印刷済み。「未印刷」と回数が並ばないようにする
      printed: printed || printCount > 0,
      lastPrinted: day(lastPrintedAt),
      printCount,
      updated: day(updatedAt),
      thumbnail: version && `/api/works/${id}/thumbnail?v=${encodeURIComponent(version)}`,
    };
  });
}

// 印刷中の記録は、終わるまで未記入に数えない。手で登録した記録は出来の記入が任意
const UNRECORDED = { outcome: null, status: { not: "printing" }, manual: false };

export default async function HomePage() {
  // 表示の出し分けはレイアウトが受け持つ。ここではデータを読ませないことだけを担う。
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  const now = new Date();
  const [record, prints, document, works, unrecorded, unrecordedTotal, startCommand, stopCommand] = await Promise.all([
    printerStore.read(),
    printerStore.recentPrints(),
    filamentStore.read(),
    findWorks(),
    prisma.print.findMany({ where: UNRECORDED, orderBy: { id: "desc" }, take: 5 }),
    prisma.print.count({ where: UNRECORDED }),
    commandStore.latest("start", now),
    commandStore.latest("stop", now),
  ]);
  const printer = buildView(record, now);
  const commands = [stopCommand, startCommand].filter((command) => command !== null).filter((c) => isShown(c, now));
  const waiting = commands.some((command) => isInFlight(command.phase));
  const stopping = stopCommand !== null && isInFlight(stopCommand.phase);
  const view = (await cookies()).get(VIEW_COOKIE)?.value === "list" ? "list" : "grid";
  const spool = buildViews(document).find((item) => item.active);
  const usageKeys = new Set(document.spools.flatMap((item) => item.usages.flatMap((usage) => usage.jobKey ?? [])));

  return (
    <>
      {/* 指示の途中は、進み具合が分かるように短くする */}
      <AutoRefresh seconds={waiting ? 5 : 15} />
      <h1 className="sr-only">ホーム</h1>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          {commands.map((command) => (
            <CommandCard key={command.id} command={command} now={now} />
          ))}
          <StatusCard view={printer} spool={spool} stop={stopping ? null : stoppableJob(printer)} />
        </div>
        <div className="min-w-0 space-y-4">
          <Unrecorded prints={unrecorded} total={unrecordedTotal} now={now} />
          <PrintList prints={prints} usageKeys={usageKeys} files={fileGroups(works)} now={now} />
        </div>
      </div>
      <WorksList works={workCards(works, now)} initialView={view} />
    </>
  );
}
