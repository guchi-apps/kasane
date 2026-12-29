"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { LinkPending } from "../link-pending";

// 絞り込みはホームのURLにある。詳細や印刷の記録を経由しても戻れるよう、タブ内に覚えておく
const QUERY_KEY = "sekiso:works-query";
const RETURN_KEY = "sekiso:works-return";

export function saveListQuery(query: string) {
  sessionStorage.setItem(QUERY_KEY, query);
}

/** 「‹ 作品一覧」で戻ってきたかを1回だけ返す */
export function takeListReturn() {
  const returned = sessionStorage.getItem(RETURN_KEY) !== null;
  sessionStorage.removeItem(RETURN_KEY);
  return returned;
}

const subscribe = () => () => {};
const storedQuery = () => sessionStorage.getItem(QUERY_KEY) ?? "";
const serverQuery = () => "";

export function WorksListLink() {
  const query = useSyncExternalStore(subscribe, storedQuery, serverQuery);
  return (
    <Link
      href={query ? `/?${query}` : "/"}
      // 作品一覧はホームの下の方にある。読み込み中の枠が先に出るので #ハッシュ では移動できない
      onNavigate={() => sessionStorage.setItem(RETURN_KEY, "1")}
      className="text-slate-600 hover:underline"
    >
      ‹ 作品一覧
      <LinkPending />
    </Link>
  );
}
