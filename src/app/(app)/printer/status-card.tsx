import type { SpoolView } from "@/lib/filament/calc";
import { formatGrams } from "@/lib/filament/format";
import { errorCodesOf } from "@/lib/printer/command";
import { groupByGuide } from "@/lib/printer/error-guide";
import { isActive, type PrinterView, type Snapshot } from "@/lib/printer/state";
import { acknowledgePrint } from "./actions";
import { StopButton } from "./command-buttons";
import { formatAge, formatMinutes, formatTime } from "./format";

export const STATE_LABEL = {
  idle: "待機中",
  preparing: "準備中",
  printing: "印刷中",
  paused: "一時停止",
  finished: "完了",
  failed: "停止",
  unknown: "不明",
} as const;

/** 現在値が分からないときの見出し。[札, 題, 説明] */
export function missingLabel(view: PrinterView): [string, string, string] {
  switch (view.connection) {
    case "printer_offline":
      return ["未接続", "プリンターに接続できません", "電源が切れているか、ネットワークに届きません。"];
    case "collector_stale":
      return ["不明", "現在の状態は不明です", "収集が止まっている可能性があります。古い進捗や温度は表示しません。"];
    case "online":
      return ["不明", "状態を読み込んでいます", "プリンターの状態がまだ届いていません。"];
    default:
      return ["未受信", "まだ状態を受け取っていません", "収集プログラムから状態が届くと、ここに表示します。"];
  }
}

/** 画面に出す状態と札の色。「取り出した」後は待機中として出す */
export function shownState(printer: Snapshot, acknowledged: boolean) {
  const ended = printer.state === "finished" || printer.state === "failed";
  const state = ended && acknowledged ? "idle" : printer.state;
  const tone =
    state === "finished"
      ? "bg-emerald-100 text-emerald-800"
      : state === "failed" || state === "paused"
        ? "bg-amber-100 text-amber-800"
        : isActive(state)
          ? "bg-slate-900 text-white"
          : "bg-slate-200";
  return { state, tone };
}

export function AcknowledgeButton() {
  return (
    <form action={acknowledgePrint}>
      <button type="submit" className="mt-3 h-11 w-full rounded-lg bg-slate-900 text-sm font-bold text-white">
        取り出した
      </button>
    </form>
  );
}

const CARD = "rounded-card p-4";

export function StatusCard({
  view,
  spool,
  stop,
  receiving,
}: {
  view: PrinterView;
  spool: SpoolView | undefined;
  /** 停止を出せる造形。出せないときと、停止の指示の途中は null */
  stop: { name: string; printKey: string | null } | null;
  /** DeskMiniが指示を受け取れているか */
  receiving: boolean;
}) {
  const age = view.ageSeconds === null ? null : `最終受信 ${formatAge(view.ageSeconds)}`;
  const printer = view.printer;

  // 現在値が分からないときは、古い進捗や温度を出さない
  if (!printer) {
    const [tag, title, note] = missingLabel(view);
    return (
      <section aria-label="プリンターの状態" className={`${CARD} bg-white`}>
        <Head tag={tag} tone="bg-slate-300" age={age} />
        <p className="mt-2 text-lg font-bold">{title}</p>
        <p className="mt-1 text-sm text-slate-600">{note}</p>
        {stop && <StopButton name={stop.name} printKey={stop.printKey} unreachable={!receiving} />}
        <div className="mt-3">
          <Spool spool={spool} />
        </div>
      </section>
    );
  }

  const busy = isActive(printer.state);
  const { state, tone } = shownState(printer, view.acknowledged);
  const { job } = printer;

  return (
    <section aria-label="プリンターの状態" className={`${CARD} bg-white`}>
      <Head tag={STATE_LABEL[state]} tone={tone} age={age} />
      {state !== "idle" && job.name && <p className="mt-2 text-lg font-bold break-words">{job.name}</p>}
      {busy && <Progress job={job} />}
      {(state === "finished" || state === "failed") && (
        <>
          <p className="mt-1 text-sm text-slate-600">
            {state === "finished" ? "印刷が終わりました。" : `印刷が停止しました（${job.progressPercent ?? "?"}%）。`}
          </p>
          <AcknowledgeButton />
        </>
      )}
      <Errors printer={printer} />
      <dl className="mt-3 grid grid-cols-2 gap-2">
        <Temperature label="ノズル" value={printer.nozzle} />
        <Temperature label="ベッド" value={printer.bed} />
      </dl>
      <div className="mt-2">
        <Spool spool={spool} planned={busy ? job.filament?.totalGrams : undefined} />
      </div>
      {stop && <StopButton name={stop.name} printKey={stop.printKey} unreachable={!receiving} />}
    </section>
  );
}

export function Head({ tag, tone, age }: { tag: string; tone: string; age: string | null }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={`rounded-full px-3 py-0.5 text-xs font-bold ${tone}`}>{tag}</span>
      {age && <span className="text-xs text-slate-600">{age}</span>}
    </div>
  );
}

function Progress({ job }: { job: Snapshot["job"] }) {
  const percent = job.progressPercent;
  return (
    <>
      <div className="mt-2 flex items-end justify-between gap-3 tabular-nums">
        <p className="text-5xl leading-none font-bold">
          {percent ?? "-"}
          <span className="text-xl">%</span>
        </p>
        <p className="text-right text-sm">
          {job.remainingMinutes !== null && (
            <>
              残り <strong className="text-lg">{formatMinutes(job.remainingMinutes)}</strong>
              <br />
            </>
          )}
          {job.estimatedFinishAt && `終了の目安 ${formatTime(new Date(job.estimatedFinishAt))}`}
        </p>
      </div>
      <div
        role="meter"
        aria-label="印刷の進捗"
        aria-valuenow={percent ?? 0}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-200"
      >
        <div className="h-full rounded-full bg-emerald-600" style={{ width: `${percent ?? 0}%` }} />
      </div>
      {job.layer !== null && job.totalLayers !== null && (
        <p className="mt-1 text-xs text-slate-600 tabular-nums">
          層 {job.layer} / {job.totalLayers}
        </p>
      )}
    </>
  );
}

function Errors({ printer }: { printer: Snapshot }) {
  const codes = errorCodesOf(printer);
  if (codes.length === 0) return null;
  return (
    <div role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
      <p className="text-xs font-bold">プリンターでエラーが出ています</p>
      <ul className="divide-y divide-red-200">
        {groupByGuide(codes).map(({ guide, codes }) => (
          <li key={codes[0]} className="py-2 last:pb-0">
            {guide && (
              <>
                <p className="text-base font-bold text-red-900">{guide.summary}</p>
                <ol className="my-1.5 list-decimal space-y-0.5 pl-5 leading-relaxed text-slate-900">
                  {guide.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                {guide.caution && (
                  <p className="mb-1.5 rounded-md bg-amber-100 px-2 py-1.5 text-xs font-bold text-amber-900">
                    <span aria-hidden>⚠ </span>
                    {guide.caution}
                  </p>
                )}
              </>
            )}
            <p className={`font-mono break-all ${guide ? "text-xs" : "text-sm"}`}>{codes.join("、")}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Temperature({ label, value }: { label: string; value: Snapshot["nozzle"] }) {
  return (
    <div className="rounded-lg bg-slate-100 px-3 py-2">
      <dt className="text-xs text-slate-600">{label}</dt>
      <dd className="font-bold tabular-nums">
        {value.temperature ?? "-"}
        <span className="text-xs font-normal text-slate-600">
          {" "}
          {value.target ? `/ ${value.target}℃` : "℃"}
        </span>
      </dd>
    </div>
  );
}

function Spool({ spool, planned }: { spool: SpoolView | undefined; planned?: number }) {
  return (
    <div className="rounded-lg bg-slate-100 px-3 py-2">
      <p className="text-xs text-slate-600">使用中のスプール</p>
      {spool ? (
        <p className="flex flex-wrap items-center gap-x-2 font-bold">
          <span
            aria-hidden
            className="size-3 rounded-full border border-slate-300"
            style={{ background: spool.color ?? "transparent" }}
          />
          <span className="break-words">{spool.name}</span>
          <span className="text-xs font-normal text-slate-600 tabular-nums">
            残り {formatGrams(spool.remainingG)} g{planned !== undefined && `・この印刷の予定 ${formatGrams(planned)} g`}
          </span>
        </p>
      ) : (
        <p className="text-sm">選ばれていません</p>
      )}
    </div>
  );
}
