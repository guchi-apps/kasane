// 作品一覧の表示の形。端末ごとに覚える。サーバー側でも読むので、"use client" の外に置く
export type WorksView = "grid" | "list";
export const VIEW_COOKIE = "works_view";
export const SORT_COOKIE = "works_sort";
