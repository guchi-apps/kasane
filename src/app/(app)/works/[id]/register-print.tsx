"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { MAX_PHOTOS_PER_PRINT, OUTCOMES } from "@/lib/results/results";
import { Choices } from "../../prints/[id]/choices";
import { shrinkPhoto } from "../../prints/[id]/shrink-photo";
import { uploadPhotos } from "../../prints/upload-photos";
import { registerPrint } from "./actions";

const INPUT = "mt-1 block h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base";

export function RegisterPrint({
  workId,
  files,
  initialFileId,
  today,
  close,
}: {
  workId: number;
  files: { id: number; name: string }[];
  initialFileId: number | null;
  today: string;
  close: () => void;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [date, setDate] = useState(today);
  const [fileId, setFileId] = useState(String(initialFileId ?? files[0]?.id ?? ""));
  const [outcome, setOutcome] = useState("");
  const [memo, setMemo] = useState("");
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  // 記録はできたが写真を送りきれなかった。もう一度登録させると記録が二重になる
  const [partial, setPartial] = useState<{ printId: number; message: string } | null>(null);
  const [pending, start] = useTransition();

  // 縦に並ぶ画面では、押したボタンより下に開くので見える位置へ送る
  // 戻り値を返さない。Chromeの scrollIntoView はPromiseを返し、Reactが後始末の関数として呼んで落ちる
  useEffect(() => {
    form.current?.scrollIntoView({ block: "nearest" });
  }, []);

  const submit = () =>
    start(async () => {
      setError(null);
      try {
        // 読めない写真は、記録を作る前に分かるようにする
        const bodies: Blob[] = [];
        for (const { file } of photos) {
          const body = await shrinkPhoto(file).catch(() => null);
          if (!body) return setError(`「${file.name}」は読み取れませんでした。外してからもう一度登録してください`);
          bodies.push(body);
        }
        const data = new FormData();
        data.set("date", date);
        data.set("fileId", fileId);
        data.set("outcome", outcome);
        data.set("memo", memo);
        const result = await registerPrint(workId, data);
        if ("error" in result) return setError(result.error);
        const failed = await uploadPhotos(result.printId, bodies);
        router.refresh();
        if (failed) return setPartial({ printId: result.printId, message: failed });
        close();
      } catch {
        setError("登録できたか確かめられませんでした。画面を読み込み直して、印刷の履歴を確認してください");
      }
    });

  const addPhotos = (added: File[]) => {
    const room = MAX_PHOTOS_PER_PRINT - photos.length;
    setError(added.length > room ? `写真は${MAX_PHOTOS_PER_PRINT}枚までです` : null);
    setPhotos([...photos, ...added.slice(0, room).map((file) => ({ file, url: URL.createObjectURL(file) }))]);
  };

  if (partial) {
    return (
      <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
        <p role="alert">印刷は登録しましたが、写真を送りきれませんでした。{partial.message}</p>
        <div className="flex gap-2">
          <Link href={`/prints/${partial.printId}`} className="rounded-lg bg-slate-900 px-4 py-2 font-bold text-white">
            記録を開いて写真を足す
          </Link>
          <button type="button" onClick={close} className="rounded-lg border border-slate-300 bg-white px-4 py-2">
            閉じる
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      ref={form}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 text-sm"
    >
      <h2 className="font-bold">印刷を登録</h2>
      <label className="block">
        印刷日
        <input type="date" required min="2000-01-01" max={today} value={date} onChange={(event) => setDate(event.target.value)} className={INPUT} />
      </label>
      <label className="block">
        印刷したファイル
        <select required value={fileId} onChange={(event) => setFileId(event.target.value)} className={INPUT}>
          {files.map((file) => (
            <option key={file.id} value={file.id}>
              {file.name}
            </option>
          ))}
        </select>
      </label>
      <div>
        <p>写真（{MAX_PHOTOS_PER_PRINT}枚まで・任意）</p>
        <ul className="mt-1 grid grid-cols-3 gap-2">
          {photos.map((photo, index) => (
            <li key={photo.url} className="relative aspect-square">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.url} alt={`選んだ写真${index + 1}`} className="size-full rounded-lg object-cover" />
              <button
                type="button"
                disabled={pending}
                onClick={() => setPhotos(photos.filter((item) => item !== photo))}
                aria-label={`写真${index + 1}を外す`}
                className="absolute top-0 right-0 size-11 p-2"
              >
                <span aria-hidden className="flex size-7 items-center justify-center rounded-full bg-slate-900/80 text-xs text-white">
                  ✕
                </span>
              </button>
            </li>
          ))}
          {photos.length < MAX_PHOTOS_PER_PRINT && (
            <li className="aspect-square">
              <label className="flex size-full cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-400 text-center text-xs font-bold focus-within:outline-2">
                <span aria-hidden className="text-lg">＋</span>
                写真を追加
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={pending}
                  className="sr-only"
                  onChange={(event) => {
                    const added = [...(event.target.files ?? [])];
                    event.target.value = "";
                    addPhotos(added);
                  }}
                />
              </label>
            </li>
          )}
        </ul>
        <p className="mt-1 text-xs text-slate-600">縮小し、位置情報を消してから保存します。</p>
      </div>
      <div>
        <p className="mb-1">出来（任意）</p>
        <Choices
          name="register-outcome"
          label="出来"
          options={Object.entries(OUTCOMES).map(([value, [label]]) => [value, label])}
          value={outcome}
          onChange={setOutcome}
          required={false}
        />
      </div>
      <label className="block">
        メモ（任意）
        <textarea rows={3} maxLength={5000} value={memo} onChange={(event) => setMemo(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base" />
      </label>
      <p className="text-xs text-slate-600">フィラメントの残量は引きません。</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className="rounded-lg bg-slate-900 px-4 py-2 font-bold text-white disabled:opacity-50">
          {pending ? "登録中…" : "登録する"}
        </button>
        <button type="button" disabled={pending} onClick={close} className="rounded-lg border border-slate-300 bg-white px-4 py-2">
          やめる
        </button>
      </div>
    </form>
  );
}
