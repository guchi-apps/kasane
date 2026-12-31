"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  filterWorks,
  NO_CATEGORY,
  sortWorks,
  type ListWork,
  type PrintFilter,
  type WorkSort,
} from "@/lib/works/catalog";
import { browseFolder } from "@/lib/works/folders";
import { isHidden, KEEPS, type Keep } from "@/lib/works/keep";
import { IntentLink } from "../link-pending";
import { saveListQuery } from "./list-link";
import { stopDrawing, type DrawJob } from "./render-queue";
import { SORT_COOKIE, VIEW_COOKIE, type WorksView } from "./view";
import { WorkThumbnail } from "./work-thumbnail";
import { DriveImportBar, type DriveStatus } from "./drive-import-bar";

export type WorkCard = ListWork & {
  id: number;
  /** 仕分け。null は未整理 */
  keep: Keep | null;
  /** 分類より下で、ファイルがあるフォルダ。分類の直下は空文字 */
  folders: string[];
  thumbnail: string | null;
  /** 画像が無い・古いときに、ブラウザで描くファイル。描けなければ null */
  draw: (DrawJob & { redraw: boolean }) | null;
  /** 日付はサーバーで整形した文字列。記録が無い・日付の指定が無ければ null */
  lastPrinted: string | null;
  printCount: number;
  updated: string | null;
  /** 現存するファイルの作成日のうち最も新しいもの */
  createdAt: number | null;
  created: string | null;
  newest: boolean;
  /** 同じセットの作品数。セットに入っていなければ 0 */
  setSize: number;
};

const VIEWS: [WorksView, string][] = [
  ["grid", "▦ グリッド"],
  ["list", "☰ リスト"],
];

// Cookieを正にする。「戻る」で古い initialView のまま描き直されても、選んだ表示になる
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const hasCookie = (name: string, value: string) => document.cookie.split("; ").includes(`${name}=${value}`);
const readView = (): WorksView => (hasCookie(VIEW_COOKIE, "list") ? "list" : "grid");
const readSort = (): WorkSort => (hasCookie(SORT_COOKIE, "name") ? "name" : "created");
const saveCookie = (name: string, value: string) => {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
  for (const listener of listeners) listener();
};
const saveView = (view: WorksView) => saveCookie(VIEW_COOKIE, view);

const PRINT_FILTERS: [PrintFilter, string][] = [
  ["all", "すべて"],
  ["printed", "印刷済み"],
  ["unprinted", "未印刷"],
];

const Printed = ({ printed }: { printed: boolean }) => (
  <span className={printed ? "shrink-0 font-bold text-teal-700" : "shrink-0"}>
    {printed ? "✓ 印刷済み" : "未印刷"}
  </span>
);

const NewTag = () => (
  <span className="rounded-md bg-amber-400 px-2 py-0.5 text-xs font-bold text-slate-900">最新</span>
);

/** 隠している作品を出したときだけ、分類の後ろに仕分けを添える */
const categoryOf = (work: WorkCard) =>
  [work.category || NO_CATEGORY, isHidden(work.keep) && KEEPS.find(([keep]) => keep === work.keep)?.[1]]
    .filter(Boolean)
    .join("・");

// 見出し行と各行で列を揃える。広い画面だけで使う
const COLUMNS = "lg:grid-cols-[3.5rem_minmax(0,1fr)_9rem_5rem_6rem_3.5rem_6rem_5.5rem]";

function WorkRow({ work }: { work: WorkCard }) {
  const count = work.printCount ? `${work.printCount}回` : "—";
  const lastPrinted = work.lastPrinted ?? (work.printCount ? "日付なし" : "—");
  return (
    <li>
      <IntentLink
        href={`/works/${work.id}`}
        place="cover"
        className={`relative grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-sm ${COLUMNS}`}
      >
        <WorkThumbnail thumbnail={work.thumbnail} draw={work.draw} className="size-14 overflow-hidden rounded-md" compact />
        <div className="min-w-0">
          <p className="flex items-center gap-1.5">
            <span className="truncate font-bold">{work.name}</span>
            {work.newest && <NewTag />}
          </p>
          <p className="truncate text-xs text-slate-600 lg:hidden">
            {categoryOf(work)}・作成 {work.created ?? "—"}
          </p>
          {work.setSize > 0 && <p className="text-xs text-slate-600">⧉ セット {work.setSize}点</p>}
        </div>
        <div className="text-right text-xs text-slate-600 lg:hidden">
          <Printed printed={work.printed} />
          <p>{work.printCount ? `${lastPrinted}・${count}` : "記録なし"}</p>
        </div>
        <span className="hidden truncate text-slate-600 lg:block">{categoryOf(work)}</span>
        <span className="hidden lg:block">
          <span className="sr-only">作成日 </span>
          {work.created ?? "—"}
        </span>
        <span className="hidden lg:block">
          <span className="sr-only">最後の印刷 </span>
          {lastPrinted}
        </span>
        <span className="hidden lg:block">
          <span className="sr-only">印刷回数 </span>
          {count}
        </span>
        <span className="hidden text-slate-600 lg:block">
          <span className="sr-only">ファイル更新 </span>
          {work.updated ?? "—"}
        </span>
        <span className="hidden text-xs text-slate-600 lg:block">
          <Printed printed={work.printed} />
        </span>
      </IntentLink>
    </li>
  );
}

const chip = (on: boolean) =>
  `shrink-0 rounded-full border px-3 py-1.5 text-sm ${
    on ? "border-slate-900 bg-slate-900 text-white" : "border-transparent bg-white"
  }`;

export function WorksList({
  works,
  initialView,
  initialSort,
  drive,
}: {
  works: WorkCard[];
  initialView: WorksView;
  initialSort: WorkSort;
  drive: DriveStatus;
}) {
  const view = useSyncExternalStore(subscribe, readView, () => initialView);
  const sort = useSyncExternalStore(subscribe, readSort, () => initialSort);
  // 絞り込みはURLに持つ。詳細から「戻る」で同じ状態になる
  const params = useSearchParams();
  // 入力欄の値はURLの反映を待たない。待つと日本語入力の途中で文字が崩れる
  const [query, setQuery] = useState(params.get("q") ?? "");
  // 「戻る」やメニューの移動でURLの検索語が変わったら、入力欄も合わせる。params は描き直しが遅れるので、
  // 今のURLから読む（入力中はすでに同じ値なので、変換中の文字は崩れず、描き直しも増えない）。
  // リンクでの移動はイベントが無く、URLは描画の後に書き換わるので、エフェクトで取り込む
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setQuery(new URLSearchParams(window.location.search).get("q") ?? ""), [params]);
  const category = params.get("category");
  const print = PRINT_FILTERS.find(([value]) => value === params.get("print"))?.[0] ?? "all";

  const showHidden = params.get("all") === "1";
  const hiddenCount = works.filter((work) => isHidden(work.keep)).length;
  const unsorted = works.filter((work) => work.keep === null).length;
  const listed = showHidden ? works : works.filter((work) => !isHidden(work.keep));

  // フォルダは分類を選んだときだけ。全分類ではまとめて出す
  const folder = category === null ? "" : (params.get("folder") ?? "");

  // 詳細の「‹ 作品一覧」が同じ条件へ戻れるように覚える
  useEffect(() => saveListQuery(params.toString()), [params]);

  // 続けて操作すると params は描き直し前の値なので、今のURLから作る
  const urlWith = (key: string, value: string | null) => {
    const next = new URLSearchParams(window.location.search);
    if (value === null) next.delete(key);
    else next.set(key, value);
    // フォルダは分類の下の場所なので、分類を変えたら引き継がない
    if (key === "category") next.delete("folder");
    return next.size ? `?${next}` : window.location.pathname;
  };
  const set = (key: string, value: string | null) => window.history.replaceState(null, "", urlWith(key, value));
  // フォルダの移動は履歴に積み、ブラウザの「戻る」で上へ戻れるようにする
  const openFolder = (path: string) => window.history.pushState(null, "", urlWith("folder", path || null));

  const counts = new Map<string, number>();
  for (const work of listed) counts.set(work.category, (counts.get(work.category) ?? 0) + 1);
  const categories = [...counts].sort(([a], [b]) => a.localeCompare(b, "ja"));
  const matched = filterWorks(listed, { query, category, print });
  const browsed =
    category === null
      ? { folders: [], works: matched }
      : browseFolder(matched, folder, query.trim() !== "" || print !== "all");
  const shown = sortWorks(browsed.works, sort);
  const trail = folder ? folder.split("/") : [];
  // 一覧を離れたら、描いている途中の読み込みをやめる
  useEffect(() => stopDrawing, []);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h1 className="page-title">作品</h1>
          {works.length > 0 && (
            <IntentLink href="/works/tidy" className="py-1 text-sm font-bold text-orange-700">
              整理する{unsorted > 0 && `（未整理 ${unsorted}）`}
            </IntentLink>
          )}
        </div>
        {/* スマホ幅でも1段に収める。収まらないほど狭いときだけ折り返す */}
        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto">
        <label className="flex items-center gap-1.5 text-sm text-slate-600">
          <span className="sr-only sm:not-sr-only">並び順</span>
          <select
            value={sort}
            onChange={(event) => saveCookie(SORT_COOKIE, event.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-slate-900"
          >
            <option value="created">作成日が新しい順</option>
            <option value="name">名前順</option>
          </select>
        </label>
        <div role="group" aria-label="表示の形" className="flex overflow-hidden rounded-lg border border-slate-300 bg-white text-sm">
          {VIEWS.map(([value, text]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              className={`px-2.5 py-1.5 sm:px-3 ${view === value ? "bg-slate-900 text-white" : ""}`}
              onClick={() => saveView(value)}
            >
              {text}
            </button>
          ))}
        </div>
        </div>
      </div>
      <DriveImportBar status={drive} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            set("q", event.target.value || null);
          }}
          placeholder="作品名・用途・メモを検索"
          aria-label="作品を検索"
          className="h-11 min-w-48 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-base"
        />
        <div className="flex flex-wrap gap-1.5">
          {PRINT_FILTERS.map(([value, text]) => (
            <button
              key={value}
              type="button"
              aria-pressed={print === value}
              className={chip(print === value)}
              onClick={() => set("print", value === "all" ? null : value)}
            >
              {text}
            </button>
          ))}
          {(hiddenCount > 0 || showHidden) && (
            <button
              type="button"
              aria-pressed={showHidden}
              className={chip(showHidden)}
              onClick={() => set("all", showHidden ? null : "1")}
            >
              しまった作品も出す <span className="text-xs opacity-70">{hiddenCount}</span>
            </button>
          )}
        </div>
      </div>
      <div className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1">
        <button type="button" aria-pressed={category === null} className={chip(category === null)} onClick={() => set("category", null)}>
          全分類 <span className="text-xs opacity-70">{listed.length}</span>
        </button>
        {categories.map(([name, count]) => (
          <button
            key={name}
            type="button"
            aria-pressed={category === name}
            className={chip(category === name)}
            onClick={() => set("category", name)}
          >
            {name || NO_CATEGORY} <span className="text-xs opacity-70">{count}</span>
          </button>
        ))}
      </div>

      {trail.length > 0 && (
        <nav aria-label="フォルダの場所" className="mt-2 flex flex-wrap items-center gap-x-1 text-sm">
          <button type="button" className="py-1 font-bold text-orange-700" onClick={() => openFolder("")}>
            ‹ {category || NO_CATEGORY}
          </button>
          {trail.map((name, index) => (
            <span key={index} className="flex items-center gap-x-1">
              <span aria-hidden className="text-slate-400">/</span>
              {index === trail.length - 1 ? (
                <span aria-current="page" className="py-1 font-bold">{name}</span>
              ) : (
                <button
                  type="button"
                  className="py-1 font-bold text-orange-700"
                  onClick={() => openFolder(trail.slice(0, index + 1).join("/"))}
                >
                  {name}
                </button>
              )}
            </span>
          ))}
        </nav>
      )}
      {browsed.folders.length > 0 && (
        <ul aria-label="フォルダ" className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {browsed.folders.map((child) => (
            <li key={child.path} className="min-w-0">
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-card bg-white px-3 py-3 text-left text-sm"
                onClick={() => openFolder(child.path)}
              >
                <span aria-hidden>📁</span>
                <span className="min-w-0 flex-1 truncate font-bold">{child.name}</span>
                <span className="text-xs text-slate-600">{child.count}点</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {shown.length === 0 && browsed.folders.length > 0 ? null : shown.length === 0 ? (
        <p className="mt-6 text-sm text-slate-600">
          {works.length === 0
            ? "作品はまだありません。上の「取り込む」でドライブから取り込めます。"
            : "条件に合う作品はありません。検索の語や絞り込みを変えてください。"}
        </p>
      ) : view === "list" ? (
        <div className="mt-3 overflow-hidden rounded-card bg-white">
          <div aria-hidden className={`hidden gap-3 border-b border-slate-200 px-3 py-1.5 text-xs text-slate-500 lg:grid ${COLUMNS}`}>
            <span />
            <span>作品名</span>
            <span>分類</span>
            <span>作成日</span>
            <span>最後の印刷</span>
            <span>回数</span>
            <span>ファイル更新</span>
            <span>状態</span>
          </div>
          <ul className="divide-y divide-slate-200">
            {shown.map((work) => (
              <WorkRow key={work.id} work={work} />
            ))}
          </ul>
        </div>
      ) : (
        <ul className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {shown.map((work) => (
            <li key={work.id} className="min-w-0 overflow-hidden rounded-card bg-white">
              <IntentLink href={`/works/${work.id}`} place="cover" className="relative block">
                <div className="relative">
                  <WorkThumbnail thumbnail={work.thumbnail} draw={work.draw} className="aspect-square" />
                  {work.newest && (
                    <span className="absolute top-2 left-2">
                      <NewTag />
                    </span>
                  )}
                  {work.setSize > 0 && (
                    <span className="absolute right-2 bottom-2 rounded-md bg-white px-2 py-0.5 text-xs font-bold">
                      ⧉ セット {work.setSize}点
                    </span>
                  )}
                </div>
                <div className="px-2.5 py-2">
                  <p className="truncate text-sm font-bold">{work.name}</p>
                  <p className="truncate text-xs text-slate-600">{categoryOf(work)}</p>
                  <p className="flex justify-between gap-2 text-xs text-slate-600">
                    <span className="truncate">作成 {work.created ?? "—"}</span>
                    <Printed printed={work.printed} />
                  </p>
                </div>
              </IntentLink>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
