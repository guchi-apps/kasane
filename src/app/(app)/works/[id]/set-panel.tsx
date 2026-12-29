"use client";

import { startTransition, useActionState, useState } from "react";
import { IntentLink } from "../../link-pending";
import { WorkThumbnail } from "../work-thumbnail";
import { addParts, removePart, type ActionState } from "./actions";

export type Part = {
  id: number;
  name: string;
  category: string;
  thumbnail: string | null;
  created: string | null;
  printed: boolean;
};

const BUTTON = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm disabled:opacity-50";
const PRIMARY = "rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const INITIAL: ActionState = { error: null, done: 0 };

function AddForm({ workId, candidates, close }: { workId: number; candidates: Part[]; close: () => void }) {
  const [state, action, pending] = useActionState(async (previous: ActionState, form: FormData) => {
    const next = await addParts(workId, previous, form);
    if (!next.error) close();
    return next;
  }, INITIAL);
  const [query, setQuery] = useState("");
  const [checked, setChecked] = useState<number[]>([]);
  const word = query.normalize("NFKC").toLowerCase();

  return (
    <form
      // action に渡すと失敗したときにフォームがリセットされ、チェックの表示が state とずれる
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData();
        for (const id of checked) data.append("partId", String(id));
        startTransition(() => action(data));
      }}
      className="mt-3 space-y-3"
    >
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        // Enterでセットを確定させない
        onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
        placeholder="作品名で探す"
        aria-label="追加する作品を探す"
        className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base"
      />
      <ul className="max-h-80 divide-y divide-slate-200 overflow-y-auto">
        {candidates.map((part) => (
          <li key={part.id} hidden={!part.name.normalize("NFKC").toLowerCase().includes(word)}>
            <label className="flex items-center gap-3 py-2">
              <input
                type="checkbox"
                className="size-5 shrink-0"
                checked={checked.includes(part.id)}
                onChange={(event) =>
                  setChecked(event.target.checked ? [...checked, part.id] : checked.filter((id) => id !== part.id))
                }
              />
              <WorkThumbnail thumbnail={part.thumbnail} draw={null} className="size-11 shrink-0 rounded-md" />
              <span className="min-w-0">
                <span className="block font-bold break-words">{part.name}</span>
                <span className="block text-xs text-slate-600">
                  {part.category}・作成 {part.created ?? "—"}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-600">ファイルや印刷の記録はそれぞれの作品に残ります。あとから外せます。</p>
      {state.error && <p role="alert" className="text-red-700">{state.error}</p>}
      <div className="flex gap-2">
        <button type="submit" className={PRIMARY} disabled={pending || checked.length === 0}>
          セットにする
        </button>
        <button type="button" className={BUTTON} onClick={close}>
          やめる
        </button>
      </div>
    </form>
  );
}

function RemoveButton({ part }: { part: Part }) {
  const [state, action, pending] = useActionState(removePart.bind(null, part.id), INITIAL);
  return (
    <>
      <button
        type="button"
        className="text-sm text-blue-700 underline disabled:opacity-50"
        aria-label={`${part.name} をセットから外す`}
        disabled={pending}
        onClick={() => startTransition(action)}
      >
        外す
      </button>
      {state.error && <p role="alert" className="text-xs text-red-700">{state.error}</p>}
    </>
  );
}

/** parts はこの作品を含むセットの全員。セットに入っていなければ空 */
export function SetPanel({ workId, parts, candidates }: { workId: number; parts: Part[]; candidates: Part[] }) {
  const [adding, setAdding] = useState(false);
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">⧉ セットで使う部品{parts.length > 0 && `（${parts.length}点）`}</h2>
        {!adding && (
          <button type="button" className={BUTTON} onClick={() => setAdding(true)}>
            部品を追加
          </button>
        )}
      </div>
      {parts.length > 0 ? (
        <ul className="mt-3 grid grid-cols-2 gap-2">
          {parts.map((part) => (
            <li
              key={part.id}
              className={`min-w-0 overflow-hidden rounded-lg border ${part.id === workId ? "border-2 border-amber-500" : "border-slate-200"}`}
            >
              <WorkThumbnail thumbnail={part.thumbnail} draw={null} className="aspect-[4/3]" />
              <div className="px-2 py-1.5">
                <p className="truncate font-bold">{part.name}</p>
                <p className="text-xs text-slate-600">
                  作成 {part.created ?? "—"}・{part.printed ? "印刷済み" : "未印刷"}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  {part.id === workId ? (
                    <span className="text-xs text-slate-600">表示中</span>
                  ) : (
                    <IntentLink href={`/works/${part.id}`} className="relative text-blue-700 underline">
                      開く
                    </IntentLink>
                  )}
                  <RemoveButton part={part} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        !adding && <p className="mt-2 text-xs text-slate-600">組み合わせて使う作品があれば、ここでまとめられます。</p>
      )}
      {adding && <AddForm workId={workId} candidates={candidates} close={() => setAdding(false)} />}
    </section>
  );
}
