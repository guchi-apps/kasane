"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LinkPending } from "./link-pending";

const TABS = [
  { href: "/", label: "ホーム", icon: <path d="M3 11 12 4l9 7M5 10v10h14V10" /> },
  {
    href: "/fits",
    label: "はめ合い",
    icon: (
      <>
        <circle cx="9" cy="12" r="6" />
        <path d="M15 6h6v12h-6" />
      </>
    ),
  },
  {
    href: "/filament",
    label: "フィラメント",
    icon: (
      <>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
  },
  {
    href: "/settings",
    label: "設定",
    icon: (
      <>
        <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
        <circle cx="16" cy="7" r="2" />
        <circle cx="8" cy="17" r="2" />
      </>
    ),
  },
];

/** 作品と印刷の画面は、ホームの作品一覧・最近の印刷から入るのでホームの下とみなす */
function isCurrent(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/" || /^\/(works|prints)(\/|$)/.test(pathname);
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** スマホの幅だけに出す下のタブ。広い画面はヘッダーのリンクを使う */
export function TabBar() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="メニュー"
      className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] sm:hidden"
    >
      {TABS.map((tab) => {
        const current = isCurrent(tab.href, pathname);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={current ? "page" : undefined}
            className={`relative flex h-14 flex-col items-center justify-center gap-0.5 text-[10px] ${
              current ? "font-bold text-orange-700" : "text-slate-500"
            }`}
          >
            <svg
              aria-hidden
              viewBox="0 0 24 24"
              className="size-6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {tab.icon}
            </svg>
            {tab.label}
            <LinkPending place="nav" />
          </Link>
        );
      })}
    </nav>
  );
}
