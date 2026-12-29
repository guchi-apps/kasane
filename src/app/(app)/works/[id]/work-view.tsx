"use client";

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { ModelViewer } from "@/components/model-viewer";
import { NO_CATEGORY, VIEWABLE_TYPES, type WorkFields } from "@/lib/works/catalog";
import type { SlicePhase } from "@/lib/slice/slice";
import type { Keep } from "@/lib/works/keep";
import { IntentLink } from "../../link-pending";
import { KeepButtons } from "../keep-buttons";
import { mergeWork, updateWork, type ActionState } from "./actions";
import { LinkPending } from "../../link-pending";
import { PhotoGallery, type WorkPhoto } from "./photo-gallery";
import { RegisterPrint } from "./register-print";
import { SetPanel, type Part } from "./set-panel";

export type FileRow = {
  id: number;
  name: string;
  type: string;
  size: number;
  detail: string;
  present: boolean;
  /** スライス済みの `.gcode.3mf` か、sekisoでのスライス結果があるもの。「印刷する」を出す */
  printable: boolean;
  /** STL・STEP・未スライスの3MF。「スライスする」を出す */
  sliceable: boolean;
  /** 画面から頼んだスライスの状態。頼んでいなければ null */
  slicePhase: SlicePhase | null;
};

/** 一覧に出すスライスの印。できたものは「印刷する」が出るので付けない */
const SLICE_BADGES: Partial<Record<SlicePhase, [string, string]>> = {
  waiting: ["受け取り待ち", "bg-slate-200 text-slate-800"],
  slicing: ["スライス中", "bg-teal-100 text-teal-900"],
  failed: ["スライス失敗", "bg-red-100 text-red-800"],
  lost: ["スライス失敗", "bg-red-100 text-red-800"],
};

const INPUT = "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base";
const BUTTON = "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm disabled:opacity-50";
const PRIMARY = "rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const PANEL = "rounded-lg border border-slate-200 bg-white p-4";
const INITIAL: ActionState = { error: null, done: 0 };

function Info({ work }: { work: WorkFields }) {
  const rows = [
    ["分類", work.category || NO_CATEGORY],
    ["寸法", work.dimensions],
    ["用途", work.purpose],
    ["メモ", work.memo],
  ];
  return (
    <dl className={`${PANEL} grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm`}>
      {rows.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-slate-600">{term}</dt>
          <dd className="break-words whitespace-pre-wrap">{value || "—"}</dd>
        </div>
      ))}
      <dt className="text-slate-600">3D Builds</dt>
      <dd>
        {work.buildsUrl ? (
          <a href={work.buildsUrl} target="_blank" rel="noreferrer" className="text-blue-700 underline">
            モデルのページを開く ↗
          </a>
        ) : (
          "—"
        )}
      </dd>
    </dl>
  );
}

function EditForm({
  workId,
  work,
  categories,
  close,
}: {
  workId: number;
  work: WorkFields;
  categories: string[];
  close: () => void;
}) {
  const [state, action, pending] = useActionState(async (previous: ActionState, form: FormData) => {
    const next = await updateWork(workId, previous, form);
    if (!next.error) close();
    return next;
  }, INITIAL);
  const [values, setValues] = useState(work);
  const text = (key: Exclude<keyof WorkFields, "printed">) => ({
    name: key,
    value: values[key] ?? "",
    className: INPUT,
    onChange: (event: { target: { value: string } }) => setValues({ ...values, [key]: event.target.value }),
  });

  // form の action に渡すと完了後にフォームがリセットされ、保存に失敗したとき「印刷したことがある」の表示が編集前へ戻る
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
      className={`${PANEL} space-y-3 text-sm`}
    >
      <label className="block">
        作品名
        <input {...text("name")} required maxLength={255} />
      </label>
      <label className="block">
        分類
        <input {...text("category")} list="categories" maxLength={255} />
        <datalist id="categories">
          {categories.map((category) => (
            <option key={category} value={category} />
          ))}
        </datalist>
      </label>
      <label className="block">
        寸法
        <input {...text("dimensions")} placeholder="30 × 20 × 10 mm" maxLength={255} />
      </label>
      <label className="block">
        用途
        <textarea {...text("purpose")} rows={2} />
      </label>
      <label className="block">
        メモ
        <textarea {...text("memo")} rows={4} />
      </label>
      <label className="block">
        3D Buildsのリンク
        <input {...text("buildsUrl")} type="url" inputMode="url" />
      </label>
      <label className="flex items-center gap-2 py-1">
        <input
          type="checkbox"
          name="printed"
          className="size-5"
          checked={values.printed}
          onChange={(event) => setValues({ ...values, printed: event.target.checked })}
        />
        印刷したことがある
      </label>
      {state.error && <p role="alert" className="text-red-700">{state.error}</p>}
      <div className="flex gap-2">
        <button type="submit" className={PRIMARY} disabled={pending}>
          保存する
        </button>
        <button type="button" className={BUTTON} onClick={close}>
          やめる
        </button>
      </div>
    </form>
  );
}

function MergeForm({
  workId,
  name,
  others,
  close,
}: {
  workId: number;
  name: string;
  others: { id: number; label: string }[];
  close: () => void;
}) {
  const [state, action, pending] = useActionState(async (previous: ActionState, form: FormData) => {
    const next = await mergeWork(workId, previous, form);
    if (!next.error) close();
    return next;
  }, INITIAL);

  return (
    <form
      action={action}
      onSubmit={(event) => {
        const selected = others.find(
          (other) => String(other.id) === new FormData(event.currentTarget).get("sourceId"),
        );
        if (!selected || !window.confirm(`「${selected.label}」をこの作品に統合します。元に戻せません。`)) {
          event.preventDefault();
        }
      }}
      className={`${PANEL} space-y-3 text-sm`}
    >
      <p>
        取り込みで分かれた作品をまとめます。選んだ作品のファイルが「{name}」へ移り、選んだ作品は一覧から消えます。
        名前・分類はこの作品のものを使い、空欄の項目だけ選んだ作品の内容で補います。
      </p>
      <label className="block">
        統合する作品
        <select name="sourceId" required defaultValue="" className={INPUT}>
          <option value="" disabled>
            選んでください
          </option>
          {others.map((other) => (
            <option key={other.id} value={other.id}>
              {other.label}
            </option>
          ))}
        </select>
      </label>
      {state.error && <p role="alert" className="text-red-700">{state.error}</p>}
      <div className="flex gap-2">
        <button type="submit" className={PRIMARY} disabled={pending}>
          統合する
        </button>
        <button type="button" className={BUTTON} onClick={close}>
          やめる
        </button>
      </div>
    </form>
  );
}

export function WorkView({
  workId,
  work,
  keep,
  files,
  initialFileId,
  thumbnailUrl,
  categories,
  others,
  photos,
  printed,
  lastPrinted,
  today,
  parts,
  candidates,
}: {
  workId: number;
  work: WorkFields;
  keep: Keep | null;
  files: FileRow[];
  initialFileId: number | null;
  /** initialFileIdのファイルを描いた画像の送り先。要らなければ null */
  thumbnailUrl: string | null;
  categories: string[];
  others: { id: number; label: string }[];
  photos: WorkPhoto[];
  /** 見出しの表示。編集欄のチェック（`work.printed`）とは別で、完了した記録があっても true */
  printed: boolean;
  /** 最後に刷り終えた日（`YYYY-MM-DD`）。記録が無ければ null */
  lastPrinted: string | null;
  today: string;
  parts: Part[];
  candidates: Part[];
}) {
  const [selectedId, setSelectedId] = useState(initialFileId);
  const [panel, setPanel] = useState<"edit" | "merge" | "print" | null>(null);
  // 統合などで選んでいたファイルが無くなった場合は、最初の候補に戻す
  const selected = files.find((file) => file.id === selectedId) ?? files.find((file) => file.id === initialFileId);
  const close = () => setPanel(null);
  // files はサーバーで作成日の新しい順（ドライブに無いものは後ろ）に並べてある
  const newestId = files[0]?.present ? files[0].id : null;
  const [byName, setByName] = useState(false);
  const listed = byName
    ? [...files].sort(
        (a, b) => Number(b.present) - Number(a.present) || a.name.localeCompare(b.name, "ja", { numeric: true }),
      )
    : files;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="min-w-0 text-xl font-bold break-words">{work.name}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className={printed ? "text-sm font-bold text-teal-700" : "text-sm text-slate-600"}>
            {printed ? "✓ 印刷済み" : "未印刷"}
          </span>
          {lastPrinted && <span className="text-xs text-slate-600">最後の印刷 {lastPrinted}</span>}
          <button type="button" className={BUTTON} onClick={() => setPanel(panel === "edit" ? null : "edit")}>
            編集
          </button>
          <button type="button" className={BUTTON} onClick={() => setPanel(panel === "merge" ? null : "merge")}>
            統合
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <KeepButtons workId={workId} name={work.name} keep={keep} />
        {keep === "discard" && (
          <IntentLink href="/works/tidy?keep=discard" className="text-sm text-blue-700 underline">
            ドライブから消すファイルを見る
          </IntentLink>
        )}
      </div>

      <div className="mt-3 grid items-start gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-3">
          <div className="-mx-4 h-[22rem] md:mx-0 md:h-[32rem] md:overflow-hidden md:rounded-xl">
            {selected ? (
              <ModelViewer
                key={selected.id}
                url={`/api/files/${selected.id}`}
                type={selected.type}
                size={selected.size}
                thumbnailUrl={selected.id === initialFileId ? thumbnailUrl : null}
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 bg-[#252b33] p-4 text-center text-sm text-slate-200">
                <p>3Dで表示できるファイルがありません</p>
                <p className="text-slate-400">STLと3MF以外は、ダウンロードして対応するソフトで開いてください</p>
              </div>
            )}
          </div>
          <PhotoGallery photos={photos} onRegister={() => setPanel("print")} />
        </div>

        <div className="min-w-0 space-y-3">
          <SetPanel key={workId} workId={workId} parts={parts} candidates={candidates} />
          {panel === "edit" ? (
            <EditForm workId={workId} work={work} categories={categories} close={close} />
          ) : (
            <>
              {panel === "print" && (
                <RegisterPrint
                  workId={workId}
                  files={files}
                  initialFileId={selected?.id ?? null}
                  today={today}
                  close={close}
                />
              )}
              {panel === "merge" && <MergeForm workId={workId} name={work.name} others={others} close={close} />}
              <Info work={work} />
            </>
          )}
          <section className={PANEL}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold">ファイル</h2>
              <div role="group" aria-label="ファイルの並び順" className="flex overflow-hidden rounded-lg border border-slate-300 text-xs">
                {(
                  [
                    [false, "作成日順"],
                    [true, "ファイル名順"],
                  ] as const
                ).map(([value, text]) => (
                  <button
                    key={text}
                    type="button"
                    aria-pressed={byName === value}
                    className={`px-2.5 py-1.5 ${byName === value ? "bg-slate-900 text-white" : ""}`}
                    onClick={() => setByName(value)}
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
            {!files.some((file) => file.printable) && (
              <p className="mt-2 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
                {files.some((file) => file.sliceable)
                  ? "印刷するには、STL・STEP・3MFの「スライス」を押してください。"
                  : "印刷するには、STL・STEP・3MFのいずれかをドライブに置いて取り込んでください。"}
              </p>
            )}
            <ul className="mt-2 divide-y divide-slate-200">
              {listed.map((file) => {
                const viewable = VIEWABLE_TYPES.includes(file.type);
                const badge = file.slicePhase && SLICE_BADGES[file.slicePhase];
                return (
                  <li
                    key={file.id}
                    className={`-mx-4 flex flex-wrap items-center justify-between gap-2 px-4 py-2 ${file.id === selected?.id ? "bg-amber-50" : ""}`}
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-sm break-all">
                        {file.name}
                        {file.id === newestId && (
                          <span className="ml-2 rounded-md bg-amber-400 px-1.5 py-0.5 font-sans text-xs font-bold">最新</span>
                        )}
                        {badge && (
                          <span className={`ml-2 rounded-md px-1.5 py-0.5 font-sans text-xs font-bold ${badge[1]}`}>{badge[0]}</span>
                        )}
                      </p>
                      <p className="text-xs text-slate-600">
                        {file.present ? file.detail : "ドライブに見つかりません"}
                        {file.present && !viewable && "・表示できない形式"}
                      </p>
                    </div>
                    {file.present && (
                      <div className="ml-auto flex shrink-0 gap-1.5">
                        {file.printable && (
                          <Link href={`/works/${workId}/print/${file.id}`} className={PRIMARY}>
                            印刷する
                            <LinkPending />
                          </Link>
                        )}
                        {file.sliceable && (
                          <Link
                            href={`/works/${workId}/slice/${file.id}`}
                            className={BUTTON}
                            aria-label={`${file.name} をスライスする`}
                          >
                            スライス
                            <LinkPending />
                          </Link>
                        )}
                        {viewable && file.id !== selected?.id && (
                          <button type="button" className={BUTTON} onClick={() => setSelectedId(file.id)}>
                            表示
                          </button>
                        )}
                        <a href={`/api/files/${file.id}?download=1`} className={BUTTON} aria-label={`${file.name} をダウンロード`}>
                          ⤓
                        </a>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}
