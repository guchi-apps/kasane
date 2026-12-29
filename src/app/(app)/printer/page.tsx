import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { buildViews, todayJst } from "@/lib/filament/calc";
import { filamentStore } from "@/lib/filament/server";
import { isInFlight, stoppableJob } from "@/lib/printer/command";
import { commandStore, printerStore } from "@/lib/printer/server";
import { buildView } from "@/lib/printer/state";
import { FilamentBoard } from "../filament/filament-board";
import { LinkPending } from "../link-pending";
import { AutoRefresh } from "./auto-refresh";
import { CommandCard, isShown } from "./command-cards";
import { StatusCard } from "./status-card";

export const metadata: Metadata = { title: "プリンター | sekiso" };

export default async function PrinterPage() {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  const now = new Date();
  const [record, document, startCommand, stopCommand, receiving] = await Promise.all([
    printerStore.read(),
    filamentStore.read(),
    commandStore.latest("start", now),
    commandStore.latest("stop", now),
    commandStore.receiving(now),
  ]);
  const printer = buildView(record, now);
  const commands = [stopCommand, startCommand].filter((command) => command !== null).filter((c) => isShown(c, now));
  const waiting = commands.some((command) => isInFlight(command.phase));
  const stopping = stopCommand !== null && isInFlight(stopCommand.phase);
  const spools = buildViews(document);

  return (
    <>
      {/* 指示の途中は、進み具合が分かるように短くする */}
      <AutoRefresh seconds={waiting ? 5 : 15} />
      <h1 className="page-title">プリンター</h1>
      <div className="mt-4 grid items-start gap-x-4 gap-y-6 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          {commands.map((command) => (
            <CommandCard key={command.id} command={command} now={now} receiving={receiving} />
          ))}
          <StatusCard
            view={printer}
            spool={spools.find((item) => item.active)}
            stop={stopping ? null : stoppableJob(printer)}
            receiving={receiving}
          />
        </div>
        <section className="min-w-0">
          <h2 className="text-lg font-bold">フィラメント</h2>
          {/* 日付の初期値と上限は、端末の時計ではなく日本時間の今日にする */}
          <FilamentBoard spools={spools} today={todayJst()} />
          <p className="mt-6 text-center text-sm">
            <Link href="/filament/import" className="text-slate-600 underline">
              クラシオのデータを取り込む
              <LinkPending />
            </Link>
          </p>
        </section>
      </div>
    </>
  );
}
