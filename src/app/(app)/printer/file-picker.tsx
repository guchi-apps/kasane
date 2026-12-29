"use client";

import { useState, useTransition } from "react";
import { setPrintFile } from "./actions";

export type FileGroup = { workId: number; workName: string; files: { id: number; label: string }[] };

/** 印刷の記録に結び付けるファイルを選ぶ。候補の一覧は、開いた行だけ描く */
export function FilePicker({
  printId,
  fileId,
  jobName,
  files,
}: {
  printId: number;
  fileId: number | null;
  jobName: string;
  files: FileGroup[];
}) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <button type="button" className="py-1 font-bold underline" onClick={() => setOpen(true)}>
        {fileId === null ? "ファイルを選ぶ" : "変更"}
        <span className="sr-only">（{jobName}）</span>
      </button>
    );
  }

  function save(data: FormData) {
    const value = String(data.get("fileId") ?? "");
    setFailed(false);
    startTransition(async () => {
      try {
        await setPrintFile(printId, value ? Number(value) : null);
        setOpen(false);
      } catch {
        setFailed(true);
      }
    });
  }

  return (
    <form action={save} className="mt-1 flex w-full flex-wrap items-center gap-2">
      <select
        name="fileId"
        defaultValue={fileId ?? ""}
        aria-label={`${jobName} のファイル`}
        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-2 text-base"
      >
        <option value="">結び付けない</option>
        {files.map((group) => (
          <optgroup key={group.workId} label={group.workName}>
            {group.files.map((file) => (
              <option key={file.id} value={file.id}>
                {file.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <button disabled={pending} className="rounded-lg bg-slate-900 px-3 py-2 font-bold text-white disabled:opacity-50">
        保存
      </button>
      <button type="button" disabled={pending} className="py-2 underline" onClick={() => setOpen(false)}>
        やめる
      </button>
      {failed && <p className="w-full text-red-700">保存できませんでした。もう一度お試しください。</p>}
    </form>
  );
}
