"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LinkPending } from "./link-pending";

const TABS = [
  {
    href: "/",
    label: "ホーム",
    icon: <path d="M12 3 2.5 11.2h2.7V20a1 1 0 0 0 1 1H10v-6h4v6h3.8a1 1 0 0 0 1-1v-8.8h2.7z" />,
    // 印刷の記録は、ホームの「最近の印刷」から入る
    paths: /^\/($|prints(\/|$))/,
  },
  {
    href: "/works",
    label: "作品",
    icon: <path d="M12 2 3.5 6.5 12 11l8.5-4.5zM3 8.2V17l8.2 4.6v-9zM21 8.2V17l-8.2 4.6v-9z" />,
    paths: /^\/works(\/|$)/,
  },
  {
    href: "/printer",
    label: "プリンター",
    icon: (
      <path
        fillRule="evenodd"
        d="M4 2h16a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm2 3v3h3.5v2.5L12 13l2.5-2.5V8H18V5zm0 12v2h12v-2h-2.5v-2h-7v2z"
      />
    ),
    paths: /^\/(printer|filament)(\/|$)/,
  },
  {
    href: "/settings",
    label: "設定",
    icon: (
      <path d="M3 6h8.2a3 3 0 0 1 5.6 0H21v2h-4.2a3 3 0 0 1-5.6 0H3zm0 10h2.2a3 3 0 0 1 5.6 0H21v2H10.8a3 3 0 0 1-5.6 0H3z" />
    ),
    paths: /^\/settings(\/|$)/,
  },
];

export function Brand() {
  return (
    <span className="flex items-center gap-2 text-lg font-extrabold">
      {/* eslint-disable-next-line @next/next/no-img-element -- 静的なSVGで、最適化の対象が無い */}
      <img src="/sekiso-icon.svg" alt="" width={26} height={26} />
      sekiso
    </span>
  );
}

/** 浮いたメニュー。スマホの幅では画面の下、広い画面では上に出す */
export function TabBar() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="メニュー"
      className="glass fixed z-20 flex rounded-full p-1 max-sm:inset-x-5 max-sm:bottom-[max(1rem,calc(env(safe-area-inset-bottom)-0.625rem))] sm:top-[calc(1.125rem+env(safe-area-inset-top))] sm:left-1/2 sm:-translate-x-1/2"
    >
      <span className="hidden items-center pr-4 pl-3 sm:flex">
        <Brand />
      </span>
      {TABS.map((tab) => {
        const current = tab.paths.test(pathname);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={current ? "page" : undefined}
            className={`relative flex items-center justify-center rounded-full font-semibold whitespace-nowrap max-sm:h-14 max-sm:flex-1 max-sm:flex-col max-sm:gap-px max-sm:text-[10.5px] sm:h-11 sm:gap-1.5 sm:px-4 sm:text-sm ${
              current ? "bg-slate-900/9 text-orange-700" : "hover:bg-slate-900/5"
            }`}
          >
            <svg aria-hidden viewBox="0 0 24 24" className="size-6 sm:size-[1.2rem]" fill="currentColor">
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
