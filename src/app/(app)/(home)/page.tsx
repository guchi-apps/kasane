import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { filamentStore } from "@/lib/filament/server";
import { isInFlight } from "@/lib/printer/command";
import { commandStore, printerStore } from "@/lib/printer/server";
import { buildView } from "@/lib/printer/state";
import { sortFiles } from "@/lib/works/catalog";
import { AutoRefresh } from "../printer/auto-refresh";
import { CommandNotice, isShown } from "../printer/command-cards";
import type { FileGroup } from "../printer/file-picker";
import { PrintList } from "../printer/print-list";
import { Unrecorded } from "../prints/unrecorded";
import { headlineOf, PrinterSummary } from "./printer-summary";

const findFileOwners = () =>
  prisma.work.findMany({ include: { files: true }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }] });
type Works = Awaited<ReturnType<typeof findFileOwners>>;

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

// 印刷中の記録は、終わるまで未記入に数えない。手で登録した記録は出来の記入が任意
const UNRECORDED = { outcome: null, status: { not: "printing" }, manual: false };

export default async function HomePage() {
  // 表示の出し分けはレイアウトが受け持つ。ここではデータを読ませないことだけを担う。
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  const now = new Date();
  const [record, prints, document, works, unrecorded, unrecordedTotal, startCommand, stopCommand, receiving] = await Promise.all([
    printerStore.read(),
    printerStore.recentPrints(),
    filamentStore.read(),
    findFileOwners(),
    prisma.print.findMany({ where: UNRECORDED, orderBy: { id: "desc" }, take: 5 }),
    prisma.print.count({ where: UNRECORDED }),
    commandStore.latest("start", now),
    commandStore.latest("stop", now),
    commandStore.receiving(now),
  ]);
  const printer = buildView(record, now);
  const commands = [stopCommand, startCommand].filter((command) => command !== null).filter((c) => isShown(c, now));
  const waiting = commands.some((command) => isInFlight(command.phase));
  const usageKeys = new Set(document.spools.flatMap((item) => item.usages.flatMap((usage) => usage.jobKey ?? [])));

  return (
    <>
      {/* 指示の途中は、進み具合が分かるように短くする */}
      <AutoRefresh seconds={waiting ? 5 : 15} />
      <h1 className="page-title">
        <span className="sr-only">ホーム：</span>
        {headlineOf(printer)}
      </h1>
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          {commands.map((command) => (
            <CommandNotice key={command.id} command={command} now={now} receiving={receiving} />
          ))}
          <PrinterSummary view={printer} />
          <Unrecorded prints={unrecorded} total={unrecordedTotal} now={now} />
        </div>
        <div className="min-w-0">
          <PrintList prints={prints} usageKeys={usageKeys} files={fileGroups(works)} now={now} />
        </div>
      </div>
    </>
  );
}
