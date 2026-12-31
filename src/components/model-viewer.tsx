"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Scene } from "./model-scene";

type Status =
  | { kind: "loading"; received: number }
  | { kind: "parsing" }
  | { kind: "ready"; size: { x: number; y: number; z: number } }
  | { kind: "error"; message: string };

const TOOL = "rounded-lg bg-white/15 px-3 py-2 text-xs text-white hover:bg-white/25";
const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

async function download(url: string, signal: AbortSignal, progress: (received: number) => void) {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) {
    throw new Error(response.status === 401 ? "ログインが切れています" : "ファイルを取得できません");
  }
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    progress(received);
  }
  return new Blob(chunks).arrayBuffer();
}

export function ModelViewer({
  url,
  type,
  size,
  thumbnailUrl,
  plate = false,
}: {
  url: string;
  type: string;
  size: number;
  /** 指定すると、表示できた画像を一覧のサムネイルとして送る */
  thumbnailUrl: string | null;
  /** スライス結果を表示するとき。プレートの上の置いた位置のまま描く */
  plate?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene>(null);
  const [status, setStatus] = useState<Status>({ kind: "loading", received: 0 });
  const [dimensions, setDimensions] = useState(true);
  const [attempt, setAttempt] = useState(0);

  // 送り先は読み込み始めの値を使う。effectの依存に入れると、保存や統合の後の再描画でモデルを読み直してしまう
  const uploadUrl = useEffectEvent(() => thumbnailUrl);

  useEffect(() => {
    const target = uploadUrl();
    const controller = new AbortController();
    const { signal } = controller;
    let current: Scene | null = null;
    (async () => {
      setStatus({ kind: "loading", received: 0 });
      setDimensions(true);
      const { createScene, parseModel } = await import("./model-scene");
      const data = await download(url, signal, (received) => setStatus({ kind: "loading", received }));
      setStatus({ kind: "parsing" });
      const model = await parseModel(type, data, signal);
      signal.throwIfAborted();
      current = createScene(container.current!);
      scene.current = current;
      setStatus({ kind: "ready", size: current.show(model, { plate }) });
      if (target) {
        const image = await current.capture();
        if (image) await fetch(target, { method: "POST", body: image }).catch(() => {});
      }
    })().catch((error: unknown) => {
      if (signal.aborted) return;
      console.error(error);
      setStatus({ kind: "error", message: error instanceof Error ? error.message : "表示できません" });
    });
    return () => {
      controller.abort();
      current?.dispose();
      scene.current = null;
    };
  }, [url, type, attempt, plate]);

  return (
    <div className="relative h-full overflow-hidden bg-[#252b33] text-sm text-slate-200">
      <div ref={container} className="absolute inset-0 touch-none" />
      {status.kind !== "ready" && (
        <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center">
          {status.kind === "loading" && (
            <>
              <p>
                読み込んでいます {megabytes(status.received)} / {megabytes(size)} MB
              </p>
              <progress className="w-2/3 accent-amber-500" max={size || 1} value={status.received} />
            </>
          )}
          {status.kind === "parsing" && <p>解析しています…</p>}
          {status.kind === "error" && (
            <>
              <p>3Dを表示できませんでした</p>
              <p className="text-slate-400">{status.message}</p>
              <button type="button" className={TOOL} onClick={() => setAttempt((value) => value + 1)}>
                もう一度読み込む
              </button>
            </>
          )}
        </div>
      )}
      {status.kind === "ready" && (
        <>
          <p className="pointer-events-none absolute top-3 left-3 font-mono text-xs text-slate-300">
            {[status.size.x, status.size.y, status.size.z].map((value) => value.toFixed(1)).join(" × ")} mm
          </p>
          {plate && (
            <p className="pointer-events-none absolute bottom-2 left-3 text-xs text-slate-300">印刷するときの置き方</p>
          )}
          <div className="absolute top-2 right-2 flex gap-2">
            <button type="button" className={TOOL} onClick={() => scene.current?.fit()}>
              全体表示
            </button>
            <button
              type="button"
              className={TOOL}
              aria-pressed={dimensions}
              onClick={() => {
                scene.current?.setDimensions(!dimensions);
                setDimensions(!dimensions);
              }}
            >
              寸法線
            </button>
          </div>
        </>
      )}
    </div>
  );
}
