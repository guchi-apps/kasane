"use client";

import Link, { useLinkStatus } from "next/link";
import { useState, type ComponentProps } from "react";

const SPINNER = "block rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin";

const PLACE = {
  // メニュー：文字の下の余白に出し、幅を変えない
  nav: ["absolute inset-x-0 bottom-0.5 flex justify-center", "size-2.5"],
  // カード・行：上に重ねる（リンク側に relative が要る）
  cover: ["absolute inset-0 flex items-center justify-center rounded-[inherit] bg-white/65 text-slate-900", "size-6"],
  inline: ["ml-1 inline-flex align-middle", "size-3"],
};

type Place = keyof typeof PLACE;

/** 押した先へ切り替わるまでの合図。`<Link>` の中に置く。すぐ切り替わる場合は出ない（globals.css） */
export function LinkPending({ place = "inline" }: { place?: Place }) {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  const [box, spinner] = PLACE[place];
  return (
    <span className={`link-pending ${box}`}>
      <span aria-hidden className={`${SPINNER} ${spinner}`} />
      <span className="sr-only">読み込み中</span>
    </span>
  );
}

/**
 * 件数で増える一覧のリンク。見えただけでは先読みせず、ポインタが乗る・触れる・フォーカスしたときに始める。
 * ホームは15秒ごとに読み込み直し、そのたびに先読み中のリンクすべてがログイン確認からやり直しになるため。
 */
export function IntentLink({
  place,
  children,
  ...props
}: Omit<ComponentProps<typeof Link>, "prefetch"> & { place?: Place }) {
  const [intent, setIntent] = useState(false);
  const start = () => setIntent(true);
  return (
    <Link {...props} prefetch={intent ? null : false} onMouseEnter={start} onTouchStart={start} onFocus={start}>
      {children}
      <LinkPending place={place} />
    </Link>
  );
}
