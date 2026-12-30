"use client";

import { useFormStatus } from "react-dom";
import { importFromDrive } from "../settings/actions";
import { ImportButton } from "../settings/import-button";

export type DriveStatus = {
  configured: boolean;
  failed: boolean;
  /** 直前の取り込みの日時（表示用）。一度も取り込んでいなければ null */
  at: string | null;
  detail: string;
};

function Message({ status }: { status: DriveStatus }) {
  const { pending } = useFormStatus();
  const failed = status.failed && !pending;
  return (
    <div className="min-w-0 flex-1" role="status">
      <p className="text-sm">
        <span className={`font-bold ${failed ? "text-red-700" : ""}`}>
          {failed ? "ドライブ取得に失敗" : "ドライブ取得"}
        </span>{" "}
        {pending ? "取り込み中…" : (status.at ?? "まだありません")}
      </p>
      <p className="text-xs text-slate-600">
        {pending
          ? status.at && `前回: ${status.at}`
          : status.configured
            ? status.detail
            : "Googleドライブの接続が設定されていません"}
      </p>
    </div>
  );
}

export function DriveImportBar({ status }: { status: DriveStatus }) {
  return (
    <form action={importFromDrive} className="mt-3 flex items-center gap-3 rounded-card bg-white py-2.5 pr-2.5 pl-3.5">
      <Message status={status} />
      <ImportButton disabled={!status.configured} label="↻ 取り込む" />
    </form>
  );
}
