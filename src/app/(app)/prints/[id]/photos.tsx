"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { MAX_PHOTOS_PER_PRINT } from "@/lib/results/results";
import { deletePhoto } from "./actions";
import { shrinkPhoto } from "./shrink-photo";

export function Photos({ printId, photoIds }: { printId: number; photoIds: number[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const room = MAX_PHOTOS_PER_PRINT - photoIds.length;

  const add = (files: File[]) =>
    start(async () => {
      let message = files.length > room ? `写真は${MAX_PHOTOS_PER_PRINT}枚までです。先に選んだ${room}枚を追加しました` : null;
      for (const file of files.slice(0, room)) {
        try {
          const body = await shrinkPhoto(file).catch(() => null);
          if (!body) {
            message = "この写真は読み取れませんでした";
            continue;
          }
          const response = await fetch(`/api/prints/${printId}/photos`, {
            method: "POST",
            headers: { "content-type": "image/jpeg" },
            body,
          });
          if (!response.ok) {
            const result = await response.json().catch(() => null);
            message = result?.message ?? "写真を保存できませんでした";
            break;
          }
        } catch {
          message = "写真を送れませんでした。通信を確かめてください";
          break;
        }
      }
      setError(message);
      router.refresh();
    });

  const remove = (id: number) => {
    if (!window.confirm("この写真を削除します。元に戻せません。")) return;
    start(async () => setError((await deletePhoto(id, { error: null, done: 0 })).error));
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="font-bold">
        写真{" "}
        <span className="text-xs font-normal text-slate-600">
          {photoIds.length} / {MAX_PHOTOS_PER_PRINT}枚
        </span>
      </h2>
      <ul className="mt-2 grid grid-cols-3 gap-2">
        {photoIds.map((id, index) => (
          <li key={id} className="relative aspect-square">
            <a href={`/api/photos/${id}`} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/photos/${id}`} alt={`写真${index + 1}`} className="size-full rounded-lg object-cover" />
            </a>
            <button
              type="button"
              disabled={pending}
              onClick={() => remove(id)}
              aria-label={`写真${index + 1}を削除`}
              className="absolute top-0 right-0 size-11 p-2"
            >
              <span aria-hidden className="flex size-7 items-center justify-center rounded-full bg-slate-900/80 text-xs text-white">
                ✕
              </span>
            </button>
          </li>
        ))}
        {room > 0 && (
          <li className="aspect-square">
            <label
              className={`flex size-full cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-400 text-center text-xs font-bold focus-within:outline-2 ${pending ? "opacity-50" : ""}`}
            >
              <span aria-hidden className="text-lg">＋</span>
              {pending ? "処理中…" : "写真を追加"}
              <input
                type="file"
                accept="image/*"
                multiple
                disabled={pending}
                className="sr-only"
                onChange={(event) => {
                  const files = [...(event.target.files ?? [])];
                  // 同じ写真をもう一度選べるようにする
                  event.target.value = "";
                  if (files.length > 0) add(files);
                }}
              />
            </label>
          </li>
        )}
      </ul>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <p className="mt-2 text-xs text-slate-600">縮小し、位置情報を消してから保存します。</p>
    </section>
  );
}
