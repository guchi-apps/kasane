/**
 * 印刷の開始・停止の指示の決まり。DBには触らない。
 *
 * 指示は収集プログラムが1回だけ受け取る。期限（`COMMAND_TTL_MS`）を過ぎた指示は渡さず、開始の直前にも
 * 許可を取り直させる。結果が分からないときは送り直さず「要確認」にする。
 */
import { cleanText } from "../filament/calc.ts";
import { isActive, type PrinterView, type Snapshot } from "./state.ts";

export const COMMAND_TTL_MS = 2 * 60_000;
/** 指示を送ったあと、状態が変わるのを待つ時間 */
export const CONFIRM_MS = 2 * 60_000;
/** 収集は5秒ごとに指示を取りに来る。これだけ途切れたら、受け取れないとみなす */
export const RECEIVE_TIMEOUT_MS = 60_000;
/** 最後に呼ばれた時刻をDBへ書き直す間隔 */
export const SEEN_WRITE_MS = 20_000;

export const NOT_RECEIVING_REASON =
  "DeskMiniが印刷の指示を受け取っていません。DeskMiniで、収集プログラム（sekiso-printer）が動いているか、最新の版か、PRINTER_COMMAND_TOKEN が設定されているかを確かめてください";
export const STOP_UNREACHABLE_NOTE =
  "DeskMiniが指示を受け取っていないため、停止が届かないかもしれません。本体で止めてください。";

export type CommandKind = "start" | "stop";
export type CommandStatus =
  | "pending"
  | "claimed"
  | "sending"
  | "sent"
  | "confirmed"
  | "failed"
  | "canceled"
  | "unknown";

export type CommandRow = {
  kind: string;
  status: string;
  expiresAt: Date;
  sentAt: Date | null;
};

/** 画面に出す段階 */
export type CommandPhase =
  | "waiting"
  | "transferring"
  | "starting"
  | "done"
  | "needs_check"
  | "failed"
  | "expired"
  | "canceled";

export function commandPhase(command: CommandRow, now: Date): CommandPhase {
  const expired = now.getTime() >= command.expiresAt.getTime();
  switch (command.status) {
    // 開始の許可（sending）を出していないので、期限を過ぎていれば何も始まっていない
    case "pending":
      return expired ? "expired" : "waiting";
    // 停止は許可を取らずに送るので、受け取ったまま報告が無ければ、止まったかどうか分からない
    case "claimed":
      if (!expired) return "transferring";
      return command.kind === "stop" ? "needs_check" : "expired";
    // 許可を出したあとに報告が無いものは、始まったかどうか分からない
    case "sending":
      return now.getTime() >= command.expiresAt.getTime() + CONFIRM_MS ? "needs_check" : "starting";
    case "sent":
      return now.getTime() >= (command.sentAt ?? command.expiresAt).getTime() + CONFIRM_MS ? "needs_check" : "starting";
    case "confirmed":
      return "done";
    case "canceled":
      return "canceled";
    case "failed":
      return "failed";
    default:
      return "needs_check";
  }
}

export const isInFlight = (phase: CommandPhase) =>
  phase === "waiting" || phase === "transferring" || phase === "starting";

/**
 * 収集が指示を実行している最中か。実行中は次の指示を取りに来ないので、途切れとは扱わない。
 * 報告が届かないまま残った指示は、期限で打ち切る。
 */
export function isExecuting(command: Pick<CommandRow, "status" | "expiresAt">, now: Date): boolean {
  if (command.status === "claimed") return now.getTime() < command.expiresAt.getTime();
  return command.status === "sending" && now.getTime() < command.expiresAt.getTime() + CONFIRM_MS;
}

export function errorCodesOf(snapshot: Snapshot): string[] {
  return [
    ...(snapshot.errors.printError ? [snapshot.errors.printError.code] : []),
    ...snapshot.errors.hms
      .filter((item) => item.severity === "fatal" || item.severity === "serious")
      .map((item) => item.code),
  ];
}

/**
 * プリンターが開始を受けられない理由。受けられるなら null。
 * 停止・失敗の表示は次の印刷まで本体に残るので、「取り出した」で確認済みなら受ける。
 */
export function printerBlocker(view: PrinterView): string | null {
  const { printer } = view;
  // online は、最後の受信から180秒以内でプリンターに繋がっていること
  if (!printer) return "プリンターの最新の状態が分かりません";
  if (errorCodesOf(printer).length > 0) return "プリンターでエラーが出ています";
  if (printer.state === "idle" || printer.state === "finished") return null;
  if (printer.state === "failed") {
    return view.acknowledged ? null : "停止した印刷を取り出して、ホームで「取り出した」を押してください";
  }
  return "プリンターが待機中ではありません";
}

/** 停止できるのは、直近に分かっている状態が印刷中のとき。受信が古くても指示は出せる（期限で無効になる） */
export function stoppableJob(view: PrinterView): { name: string; printKey: string | null } | null {
  const snapshot = view.printer ?? view.lastKnown;
  return snapshot && isActive(snapshot.state) 
    ? { name: snapshot.job.name ?? "", printKey: snapshot.job.printKey ?? null }
    : null;
}

/** 転送先で使うファイル名とジョブ名。`.gcode.3mf` でなければ null */
export function printerFileName(path: string): { fileName: string; jobName: string } | null {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const match = /^(.*)\.gcode\.3mf$/i.exec(base);
  if (!match) return null;
  // パスの区切り・FTPやURLで意味を持つ文字・制御文字は置き換える。全角の `／` などが半角に変わるので、正規化が先
  const safe = match[1].normalize("NFKC").replace(/[\\/:*?"<>|#%\u0000-\u001f\u007f]/g, "_");
  const stem = cleanText(safe, 200).replace(/^[.\s]+/, "").trimEnd();
  return stem ? { fileName: `${stem}.gcode.3mf`, jobName: stem } : null;
}
