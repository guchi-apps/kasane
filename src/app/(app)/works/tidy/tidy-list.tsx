"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { NO_CATEGORY } from "@/lib/works/catalog";
import { keepOf, KEEPS, type Keep } from "@/lib/works/keep";
import { IntentLink } from "../../link-pending";
import { KeepButtons } from "../keep-buttons";
import { stopDrawing } from "../render-queue";
import { WorkThumbnail } from "../work-thumbnail";
import type { WorkCard } from "../works-list";

export type TidyWork = WorkCard & {
  size: string;
  viewable: boolean;
  /** ドライブに現存するファイル */
  files: { id: number; path: string; url: string }[];
  /** 消す前に確かめてほしいこと */
  notes: string[];
};

const TABS: [Keep | null, string][] = [[null, "未整理"], ...KEEPS];

const LEAD: Record<Keep | "none", string> = {
  none: "「しまう」は一覧から隠すだけで、ファイルはドライブに残ります。もう一度押すと未整理に戻ります。",
  keep: "ホームの一覧に出す作品です。",
  shelved: "ホームの一覧から隠している作品です。ファイルはドライブに残っています。",
  discard:
    "sekisoはドライブのファイルを消せません。「ドライブで開く」から、ファイルをゴミ箱へ入れてください。30日以内ならゴミ箱から戻せます。",
};

function Row({ work, showFiles, onChange }: { work: TidyWork; showFiles: boolean; onChange: () => void }) {
  const discard = work.keep === "discard";
  const gone = work.files.length === 0;
  const printed = work.printCount
    ? `${work.printCount}回・${work.lastPrinted ? `最後 ${work.lastPrinted}` : "日付なし"}`
    : "記録なし";
  const notes = [
    ...work.notes,
    ...(work.printed ? [`印刷したことがあります（${printed}）。いま使っていないか確かめてください。`] : []),
  ];
  return (
    <li className="flex flex-wrap items-center gap-3 p-3">
      <WorkThumbnail thumbnail={work.thumbnail} draw={work.draw} className="size-14 shrink-0 overflow-hidden rounded-md" compact />
      <div className="min-w-0 flex-1 basis-40">
        <IntentLink href={`/works/${work.id}`} className="text-sm font-bold break-words hover:underline">
          {work.name}
        </IntentLink>
        <p className="text-xs text-slate-600">
          {work.category || NO_CATEGORY}
          {!gone && `・ファイル${work.files.length}件 ${work.size}・更新 ${work.updated ?? "—"}`}
          {!gone && !work.viewable && "・3D表示なし"}
        </p>
        {work.printed && (
          <p className="text-xs text-slate-600">
            <span className="font-bold text-teal-700">✓ 印刷済み</span> {printed}
          </p>
        )}
        {gone && (
          <p className={`text-xs ${discard ? "font-bold text-teal-700" : "text-slate-600"}`}>
            {discard ? "✓ ドライブから消えました" : "ドライブにファイルがありません"}
          </p>
        )}
      </div>
      <KeepButtons workId={work.id} name={work.name} keep={work.keep} onChange={onChange} />
      {discard && !gone && (notes.length > 0 || showFiles) && (
        <div className="basis-full space-y-2 sm:pl-[4.25rem]">
          {notes.length > 0 && (
            <ul className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm">
              {notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
          {showFiles && (
            <ul className="divide-y divide-slate-100 text-sm">
              {work.files.map((file) => (
                <li key={file.id} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 font-mono text-xs break-all">{file.path}</span>
                  <a
                    href={file.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`${file.path} をドライブで開く`}
                    className="shrink-0 py-2 text-blue-700 underline"
                  >
                    ドライブで開く ↗
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

export function TidyList({ works }: { works: TidyWork[] }) {
  const tab = keepOf(useSearchParams().get("keep"));
  // 押した直後に行が消えて次の行がずれないよう、タブを替えるまでその場に残す
  const [held, setHeld] = useState<number[]>([]);
  useEffect(() => stopDrawing, []);

  const count = (keep: Keep | null) => works.filter((work) => work.keep === keep).length;
  const shown = works.filter((work) => work.keep === tab || held.includes(work.id));
  const groups: [string, TidyWork[]][] =
    tab === null
      ? [
          ["印刷したことがない作品", shown.filter((work) => !work.printed)],
          ["印刷したことがある作品", shown.filter((work) => work.printed)],
        ]
      : [["", shown]];

  return (
    <>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {TABS.map(([value, text]) => (
          <button
            key={text}
            type="button"
            aria-pressed={tab === value}
            className={`rounded-full border px-3 py-1.5 text-sm ${
              tab === value ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white"
            }`}
            onClick={() => {
              setHeld([]);
              window.history.replaceState(null, "", value ? `?keep=${value}` : window.location.pathname);
            }}
          >
            {text} <span className="text-xs opacity-70">{count(value)}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-sm text-slate-600">{LEAD[tab ?? "none"]}</p>
      {shown.length === 0 && (
        <p className="mt-6 text-sm">{tab === null ? "未整理の作品はありません。" : "この仕分けの作品はありません。"}</p>
      )}
      {groups.map(
        ([title, items]) =>
          items.length > 0 && (
            <section key={title} className="mt-3 overflow-hidden rounded-lg border border-slate-200 bg-white">
              {title && <h2 className="bg-slate-100 px-3 py-2 text-sm font-bold text-slate-600">{title}</h2>}
              <ul className="divide-y divide-slate-200">
                {items.map((work) => (
                  <Row
                    key={work.id}
                    work={work}
                    showFiles={tab === "discard"}
                    onChange={() => setHeld((ids) => (ids.includes(work.id) ? ids : [...ids, work.id]))}
                  />
                ))}
              </ul>
            </section>
          ),
      )}
    </>
  );
}
