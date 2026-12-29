"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { drawingOf, keyOf, requestDrawing, subscribe, type DrawJob } from "./render-queue";

export function WorkThumbnail({
  thumbnail,
  draw,
  className,
  compact = false,
}: {
  thumbnail: string | null;
  draw: (DrawJob & { redraw: boolean }) | null;
  className: string;
  /** 小さい枠では、文字を出さず回る印だけにする */
  compact?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  // 読み込めなかった画像のURL。URLが変わったら、もう一度読み込む
  const [broken, setBroken] = useState<string | null>(null);
  const key = draw && keyOf(draw);
  const drawing = useSyncExternalStore(
    subscribe,
    () => (key ? drawingOf(key) : undefined),
    () => undefined,
  );
  const failed = thumbnail !== null && broken === thumbnail;
  const wanted = draw !== null && (draw.redraw || failed);
  const { workId, fileId, type, fileKey } = draw ?? {};

  // 画面に近い間だけ順番待ちに入れる
  useEffect(() => {
    if (!wanted || !box.current) return;
    let cancel: (() => void) | null = null;
    const observer = new IntersectionObserver(
      ([entry]) => {
        cancel?.();
        cancel = entry.isIntersecting
          ? requestDrawing({ workId: workId!, fileId: fileId!, type: type!, fileKey: fileKey! })
          : null;
      },
      { rootMargin: "200px" },
    );
    observer.observe(box.current);
    return () => {
      observer.disconnect();
      cancel?.();
    };
  }, [wanted, workId, fileId, type, fileKey]);

  const src = drawing?.state === "done" ? drawing.url : failed ? null : thumbnail;

  return (
    <div
      ref={box}
      className={`relative bg-[#252b33] bg-[linear-gradient(#3a424d_1px,transparent_1px),linear-gradient(90deg,#3a424d_1px,transparent_1px)] bg-[size:20%_20%] ${className}`}
    >
      {src && (
        // 認証の要る画像なので、next/image の最適化は通さない。読めない場合は下の方眼だけになる
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={src}
          // 画面が操作できるようになる前に失敗した分は onError が呼ばれないので、ここでも拾う
          ref={(image) => {
            if (image?.complete && !image.naturalWidth) setBroken(src);
          }}
          onError={() => setBroken(src)}
          src={src}
          alt=""
          loading="lazy"
          className="absolute inset-0 size-full object-contain"
        />
      )}
      {drawing?.state === "drawing" && (
        <span
          className={`absolute left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-slate-900/85 text-[11px] whitespace-nowrap text-slate-200 ${
            compact ? "bottom-1 p-1" : "bottom-2 px-2.5 py-1"
          }`}
        >
          <span aria-hidden className="size-2.5 animate-spin rounded-full border-2 border-slate-500 border-t-amber-500" />
          <span className={compact ? "sr-only" : undefined}>描いています</span>
        </span>
      )}
    </div>
  );
}
