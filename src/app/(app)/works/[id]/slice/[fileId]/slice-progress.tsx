import type { ReactNode } from "react";
import { asSliceStage, sliceSteps, type SlicePhase, type StepState } from "@/lib/slice/slice";
import { formatTime } from "../../../../printer/format";

type Props = {
  slice: { stage: string | null; requestedAt: Date; claimedAt: Date | null; finishedAt: Date | null };
  phase: SlicePhase;
  type: string;
  now: Date;
  children?: ReactNode;
};

const TITLES: Record<SlicePhase, string> = {
  waiting: "subpcの受け取り待ち",
  slicing: "subpcが処理しています",
  done: "スライスできました",
  stale: "元のファイルが変わりました",
  failed: "スライスに失敗しました",
  lost: "subpcの応答が途切れました",
};

const STEPS: Record<StepState, { mark: string; sign: string; label: string }> = {
  done: { mark: "border-teal-700 bg-teal-700", sign: "✓", label: "完了" },
  current: { mark: "border-4 border-teal-700 bg-white", sign: "", label: "実行中" },
  failed: { mark: "border-red-700 bg-red-700", sign: "×", label: "失敗" },
  todo: { mark: "border-slate-300 bg-white", sign: "", label: "未実行" },
};

function formatSpan(from: Date, to: Date): string {
  const seconds = Math.max(0, Math.floor((to.getTime() - from.getTime()) / 1000));
  return seconds < 60 ? `${seconds}秒` : `${Math.floor(seconds / 60)}分${seconds % 60}秒`;
}

/** 依頼がどこまで進んだか。経過時間は数秒ごとに変わるので、読み上げの対象は見出しだけにする */
export function SliceProgress({ slice, phase, type, now, children }: Props) {
  const { requestedAt, claimedAt, finishedAt } = slice;
  const steps = sliceSteps(phase, asSliceStage(slice.stage));
  const notes = [
    `${formatTime(requestedAt)} に依頼`,
    claimedAt && `${formatTime(claimedAt)} に受け取り`,
    type === "step" ? "STEPはSTLへ変換してから行います" : null,
    phase === "done" && finishedAt ? `${formatTime(finishedAt)} に完了` : null,
  ];
  let time: string | null = null;
  if (phase === "waiting") time = `依頼から ${formatSpan(requestedAt, now)}`;
  else if (phase === "slicing" && claimedAt) time = `受け取りから ${formatSpan(claimedAt, now)}`;
  else if (finishedAt) time = `${formatTime(finishedAt)}${claimedAt ? `（${formatSpan(claimedAt, finishedAt)}）` : ""}`;

  return (
    <section aria-label="スライスの進み具合" className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 role="status" className="text-base font-bold">
          {TITLES[phase]}
        </h2>
        {time && <p className="text-slate-600">{time}</p>}
      </div>
      {steps && (
        <ol className="mt-3">
          {["依頼を受け付け", "subpcが元のファイルを取得", "スライス", "ドライブへ保存して確認"].map((name, index) => {
            const state = steps[index];
            const { mark, sign, label: word } = STEPS[state];
            const label = phase === "lost" && state === "failed" ? "応答なし" : word;
            return (
              <li
                key={name}
                aria-current={state === "current" ? "step" : undefined}
                className="relative flex gap-3 pb-3.5 last:pb-0"
              >
                {index < steps.length - 1 && (
                  <span
                    aria-hidden
                    className={`absolute top-6 bottom-0 left-[11px] w-0.5 ${state === "done" ? "bg-teal-700" : "bg-slate-300"}`}
                  />
                )}
                <span
                  aria-hidden
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold text-white ${mark}`}
                >
                  {sign}
                </span>
                <div className={`min-w-0 flex-1 ${state === "todo" ? "text-slate-600" : ""}`}>
                  <p className={state === "current" ? "font-bold" : ""}>{name}</p>
                  {notes[index] && <p className="text-xs text-slate-600">{notes[index]}</p>}
                </div>
                <span className="shrink-0 text-xs text-slate-600">{label}</span>
              </li>
            );
          })}
        </ol>
      )}
      {children && <div className="mt-3">{children}</div>}
    </section>
  );
}
