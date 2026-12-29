import { STOP_UNREACHABLE_NOTE, type CommandPhase } from "@/lib/printer/command";
import { CommandButton } from "./command-buttons";

export type CommandView = {
  id: number;
  kind: string;
  jobName: string;
  phase: CommandPhase;
  message: string | null;
  createdAt: Date;
  expiresAt: Date;
  claimedAt: Date | null;
  sentAt: Date | null;
  dismissedAt: Date | null;
};

const DONE_VISIBLE_MS = 5 * 60_000;
const OLD_MS = 24 * 60 * 60_000;

/** ホームに出し続ける指示かどうか */
export function isShown(command: CommandView, now: Date): boolean {
  if (command.dismissedAt || command.phase === "canceled") return false;
  const age = now.getTime() - command.createdAt.getTime();
  if (command.phase === "done") return command.kind === "start" && age < DONE_VISIBLE_MS;
  return age < OLD_MS;
}

/** 失敗・期限切れの説明。DeskMiniが指示を受け取ったかが分かるようにする */
function failureNote(command: CommandView) {
  if (command.phase === "expired") {
    if (command.claimedAt) return "DeskMiniは指示を受け取りましたが、期限（2分）内に開始できませんでした";
    const note = "DeskMiniが指示を受け取らないまま、期限（2分）が過ぎました";
    return command.kind === "stop" ? `${note}。止まっていなければ、本体で止めてください` : note;
  }
  const reason = command.message ?? "理由は分かりません";
  return command.claimedAt ? `DeskMiniは指示を受け取りました。${reason}` : reason;
}

function describe(command: CommandView, now: Date, receiving: boolean) {
  const stop = command.kind === "stop";
  const left = Math.max(0, Math.ceil((command.expiresAt.getTime() - now.getTime()) / 1000));
  switch (command.phase) {
    case "waiting":
      return {
        tag: "送信待ち",
        note: `DeskMiniが取りに来るのを待っています（期限まで${left}秒）${stop && !receiving ? `。${STOP_UNREACHABLE_NOTE}` : ""}`,
      };
    case "transferring":
      return stop
        ? { tag: "停止中", note: "停止を指示しています" }
        : { tag: "転送中", note: "ファイルをプリンターへ送っています" };
    case "starting":
      return stop
        ? { tag: "停止中", note: "停止を指示しました。止まるのを待っています" }
        : { tag: "開始待ち", note: "開始を指示しました。印刷中になるのを待っています" };
    case "done":
      return { tag: "開始済み", note: "印刷が始まりました" };
    case "needs_check":
      return {
        tag: "要確認",
        note: `${stop ? "停止" : "開始"}できたか分かりません。プリンターを見てください。自動では送り直しません。${command.message ?? ""}`,
      };
    default:
      return {
        tag: stop ? "停止できませんでした" : "開始できませんでした",
        note: failureNote(command),
      };
  }
}

export function CommandCard({ command, now, receiving }: { command: CommandView; now: Date; receiving: boolean }) {
  const { tag, note } = describe(command, now, receiving);
  const tone =
    command.phase === "needs_check"
      ? "border-amber-300 bg-amber-50"
      : command.phase === "failed" || command.phase === "expired"
        ? "border-red-200 bg-white"
        : "border-slate-200 bg-white";
  const action =
    command.kind === "start" && (command.phase === "waiting" || command.phase === "transferring")
      ? "cancel"
      : command.phase === "needs_check"
        ? "confirm"
        : command.phase === "failed" || command.phase === "expired"
          ? "close"
          : null;
  return (
    <section aria-label={command.kind === "stop" ? "停止の指示" : "開始の指示"} className={`rounded-lg border p-4 ${tone}`}>
      <span className="rounded-full bg-slate-200 px-3 py-0.5 text-xs font-bold">{tag}</span>
      {command.jobName && <p className="mt-2 font-bold break-words">{command.jobName}</p>}
      <p className="mt-1 text-sm text-slate-600">{note}</p>
      {action && <CommandButton id={command.id} action={action} />}
    </section>
  );
}
