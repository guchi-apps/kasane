"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { LinkPending } from "../link-pending";

// 絞り込みは一覧のURLにある。詳細や印刷の記録を経由しても戻れるよう、タブ内に覚えておく
const QUERY_KEY = "sekiso:works-query";

export function saveListQuery(query: string) {
  sessionStorage.setItem(QUERY_KEY, query);
}

const subscribe = () => () => {};
const storedQuery = () => sessionStorage.getItem(QUERY_KEY) ?? "";
const serverQuery = () => "";

export function WorksListLink() {
  const query = useSyncExternalStore(subscribe, storedQuery, serverQuery);
  return (
    <Link
      href={query ? `/works?${query}` : "/works"}
      className="text-slate-600 hover:underline"
    >
      ‹ 作品一覧
      <LinkPending />
    </Link>
  );
}
