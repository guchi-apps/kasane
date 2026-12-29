"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type SyntheticEvent } from "react";
import { filterWorks, NO_CATEGORY, type ListWork, type PrintFilter } from "@/lib/works/catalog";
import { IntentLink } from "../link-pending";
import { saveListQuery, takeListReturn } from "./list-link";
import { VIEW_COOKIE, type WorksView } from "./view";

export type WorkCard = ListWork & {
  id: number;
  thumbnail: string | null;
  /** 日付はサーバーで整形した文字列。記録が無い・日付の指定が無ければ null */
  lastPrinted: string | null;
  printCount: number;
  updated: string | null;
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
const readView = (): WorksView =>
  document.cookie.split("; ").includes(`${VIEW_COOKIE}=list`) ? "list" : "grid";
const saveView = (view: WorksView) => {
  document.cookie = `${VIEW_COOKIE}=${view}; path=/; max-age=31536000; samesite=lax`;
  for (const listener of listeners) listener();
};

const PRINT_FILTERS: [PrintFilter, string][] = [
  ["all", "すべて"],
  ["printed", "印刷済み"],
  ["unprinted", "未印刷"],
];

// 画像がまだ無い作品は読み込みに失敗する。壊れた画像の印を出さず、下の方眼だけにする
const hide = (event: SyntheticEvent<HTMLImageElement>) => (event.currentTarget.style.display = "none");
// 画面が操作できるようになる前に失敗した分は onError が呼ばれないので、ここで隠す
const hideIfBroken = (image: HTMLImageElement | null) => {
  if (image?.complete && !image.naturalWidth) image.style.display = "none";
};

const SQUARED =
  "relative bg-[#252b33] bg-[linear-gradient(#3a424d_1px,transparent_1px),linear-gradient(90deg,#3a424d_1px,transparent_1px)] bg-[size:20%_20%]";

function Thumbnail({ src, className }: { src: string | null; className: string }) {
  return (
    <div className={`${SQUARED} ${className}`}>
      {src && (
        // 認証の要る画像なので、next/image の最適化は通さない。読めない場合は下の方眼だけになる
        // eslint-disable-next-line @next/next/no-img-element
        <img
          // 画像が変わったら要素を作り直し、隠した状態を持ち越さない
          key={src}
          ref={hideIfBroken}
          onError={hide}
          src={src}
          alt=""
          loading="lazy"
          className="absolute inset-0 size-full object-contain"
        />
      )}
    </div>
  );
}

const Printed = ({ printed }: { printed: boolean }) => (
  <span className={printed ? "shrink-0 font-bold text-teal-700" : "shrink-0"}>
    {printed ? "✓ 印刷済み" : "未印刷"}
  </span>
);

// 見出し行と各行で列を揃える。広い画面だけで使う
const COLUMNS = "lg:grid-cols-[3.5rem_minmax(0,1fr)_10rem_6rem_4rem_6rem_6rem]";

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
        <Thumbnail src={work.thumbnail} className="size-14 overflow-hidden rounded-md" />
        <div className="min-w-0">
          <p className="truncate font-bold">{work.name}</p>
          <p className="truncate text-xs text-slate-600 lg:hidden">
            {work.category || NO_CATEGORY}・更新 {work.updated ?? "—"}
          </p>
        </div>
        <div className="text-right text-xs text-slate-600 lg:hidden">
          <Printed printed={work.printed} />
          <p>{work.printCount ? `${lastPrinted}・${count}` : "記録なし"}</p>
        </div>
        <span className="hidden truncate text-slate-600 lg:block">{work.category || NO_CATEGORY}</span>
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
    on ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white"
  }`;

export function WorksList({ works, initialView }: { works: WorkCard[]; initialView: WorksView }) {
  const view = useSyncExternalStore(subscribe, readView, () => initialView);
  // 絞り込みはURLに持つ。詳細から「戻る」で同じ状態になる
  const params = useSearchParams();
  // 入力欄の値はURLの反映を待たない。待つと日本語入力の途中で文字が崩れる
  const [query, setQuery] = useState(params.get("q") ?? "");
  const category = params.get("category");
  const print = PRINT_FILTERS.find(([value]) => value === params.get("print"))?.[0] ?? "all";

  // 詳細の「‹ 作品一覧」が同じ条件へ戻れるように覚える
  useEffect(() => saveListQuery(params.toString()), [params]);

  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (takeListReturn()) top.current?.scrollIntoView();
  }, []);

  const set = (key: string, value: string | null) => {
    // 続けて操作すると params は描き直し前の値なので、今のURLから作る
    const next = new URLSearchParams(window.location.search);
    if (value === null) next.delete(key);
    else next.set(key, value);
    window.history.replaceState(null, "", next.size ? `?${next}` : window.location.pathname);
  };

  const counts = new Map<string, number>();
  for (const work of works) counts.set(work.category, (counts.get(work.category) ?? 0) + 1);
  const categories = [...counts].sort(([a], [b]) => a.localeCompare(b, "ja"));
  const shown = filterWorks(works, { query, category, print });

  return (
    <>
      <div ref={top} className="mt-6 flex scroll-mt-12 items-center justify-between gap-2">
        <h2 className="text-xl font-bold">作品</h2>
        <div role="group" aria-label="表示の形" className="flex overflow-hidden rounded-lg border border-slate-300 bg-white text-sm">
          {VIEWS.map(([value, text]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              className={`px-3 py-1.5 ${view === value ? "bg-slate-900 text-white" : ""}`}
              onClick={() => saveView(value)}
            >
              {text}
            </button>
          ))}
        </div>
      </div>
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
        <div className="flex gap-1.5">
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
        </div>
      </div>
      <div className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1">
        <button type="button" aria-pressed={category === null} className={chip(category === null)} onClick={() => set("category", null)}>
          全分類 <span className="text-xs opacity-70">{works.length}</span>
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

      {shown.length === 0 ? (
        <p className="mt-6 text-sm text-slate-600">
          {works.length === 0
            ? "作品はまだありません。設定の「今すぐ取り込む」でドライブから取り込めます。"
            : "条件に合う作品はありません。検索の語や絞り込みを変えてください。"}
        </p>
      ) : view === "list" ? (
        <div className="mt-3 overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div aria-hidden className={`hidden gap-3 border-b border-slate-200 px-3 py-1.5 text-xs text-slate-500 lg:grid ${COLUMNS}`}>
            <span />
            <span>作品名</span>
            <span>分類</span>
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
            <li key={work.id} className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
              <IntentLink href={`/works/${work.id}`} place="cover" className="relative block">
                <Thumbnail src={work.thumbnail} className="aspect-square" />
                <div className="px-2.5 py-2">
                  <p className="truncate text-sm font-bold">{work.name}</p>
                  <p className="flex justify-between gap-2 text-xs text-slate-600">
                    <span className="truncate">{work.category || NO_CATEGORY}</span>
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
