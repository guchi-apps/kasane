// 作品一覧・詳細の表示と編集の決まりごと。DBもネットワークも触らない。

export const VIEWABLE_TYPES = ["stl", "3mf"];
export const NO_CATEGORY = "分類なし";

export type PrintFilter = "all" | "printed" | "unprinted";
export type ListFilter = { query: string; category: string | null; print: PrintFilter };

export type ListWork = {
  name: string;
  category: string;
  purpose: string | null;
  memo: string | null;
  printed: boolean;
};

const normalize = (text: string) => text.normalize("NFKC").toLowerCase();

/** 空白で区切った語がすべて、作品名・分類・用途・メモのどこかにあるものを残す。 */
export function filterWorks<T extends ListWork>(works: T[], { query, category, print }: ListFilter): T[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  return works.filter((work) => {
    if (category !== null && work.category !== category) return false;
    if (print !== "all" && work.printed !== (print === "printed")) return false;
    const text = normalize([work.name, work.category, work.purpose, work.memo].join("\n"));
    return words.every((word) => text.includes(word));
  });
}

export type SourceFile = {
  id: number;
  type: string;
  md5: string | null;
  present: boolean;
  modifiedAt: Date;
  driveCreatedAt?: Date | null;
};

/** ファイルの作成日。ドライブから取れていなければ更新日で代用する。 */
export const createdAtOf = (file: Pick<SourceFile, "modifiedAt" | "driveCreatedAt">) =>
  file.driveCreatedAt ?? file.modifiedAt;

/** サムネイルの元にするファイル。中に画像を持ちうる3MFを優先し、次にSTL。どちらも新しい方。 */
export function pickThumbnailSource<T extends SourceFile>(files: T[]): T | null {
  const latest = (type: string) =>
    files
      .filter((file) => file.present && file.type === type)
      .sort((a, b) => b.modifiedAt.getTime() - a.modifiedAt.getTime() || b.id - a.id)[0];
  return latest("3mf") ?? latest("stl") ?? null;
}

export const sourceKeyOf = (file: Pick<SourceFile, "id" | "md5">) => `${file.id}:${file.md5 ?? ""}`;

/** 作品の画像のURL。元ファイルと保存時刻の印を付けて、変わったら取り直させる。元が無ければ null */
export function thumbnailUrlOf(workId: number, files: SourceFile[], thumbnail: { updatedAt: Date } | null) {
  const source = pickThumbnailSource(files);
  if (!source) return null;
  const version = `${sourceKeyOf(source)}-${thumbnail?.updatedAt.getTime() ?? 0}`;
  return `/api/works/${workId}/thumbnail?v=${encodeURIComponent(version)}`;
}

type KeyFile = Pick<SourceFile, "id" | "md5">;
type StoredThumbnail = { sourceKey: string; data: Uint8Array };

/**
 * ブラウザが描いた画像に付ける印。元ファイルと別のファイル（画像の無い3MFに対するSTL）を描いたときは、
 * 描いた側も含める（`sourceKey` 列は64文字までなので、md5は先頭だけ）。
 */
export const renderedKeyOf = (source: KeyFile, drawn: KeyFile) =>
  drawn.id === source.id
    ? sourceKeyOf(source)
    : `${sourceKeyOf(source)}|${drawn.id}:${(drawn.md5 ?? "").slice(0, 8)}`;

/** 保存してある画像（画像なしの記録も含む）が、今の元ファイルに対するものか。 */
export const isStoredFor = (storedKey: string, source: KeyFile) =>
  storedKey === sourceKeyOf(source) || storedKey.startsWith(`${sourceKeyOf(source)}|`);

/** 描き直さなくてよい画像があるか。3MFの中の画像は、表示ファイルが変わっても使い続ける。 */
export const isThumbnailCurrent = (source: KeyFile, drawn: KeyFile, stored: StoredThumbnail | null) =>
  stored !== null &&
  stored.data.length > 0 &&
  (stored.sourceKey === sourceKeyOf(source) || stored.sourceKey === renderedKeyOf(source, drawn));

/** 一覧でブラウザが画像を描くファイルの上限。超える分は詳細を開いたときに描く。 */
export const MAX_LIST_DRAW_BYTES = 20 * 1024 * 1024;

/**
 * 一覧で、画像の取得に成功しても描き直すか（古い画像が返る場合）。
 * 画像が返らない場合は、読み込みの失敗を見て描くのでここでは扱わない。
 * 元が3MFに変わった直後は、サーバーが中の画像を取り出すので描かない。
 */
export function needsRedraw(
  source: Pick<SourceFile, "id" | "md5" | "type">,
  drawn: KeyFile,
  storedKey: string | null,
): boolean {
  if (storedKey === null || storedKey === sourceKeyOf(source) || storedKey === renderedKeyOf(source, drawn)) {
    return false;
  }
  return source.type !== "3mf" || isStoredFor(storedKey, source);
}

/**
 * ブラウザが描いた画像を保存してよいか。3MFは、中に画像が無いと確かめて記録した後だけ
 * （読み取りに失敗しただけのときは、次の表示で3MFを読み直せるように保存しない）。
 */
export function acceptsRendered(
  source: Pick<SourceFile, "id" | "md5" | "type">,
  drawn: KeyFile,
  stored: StoredThumbnail | null,
): boolean {
  if (stored && isStoredFor(stored.sourceKey, source)) {
    return stored.data.length === 0 || !isThumbnailCurrent(source, drawn, stored);
  }
  return source.type !== "3mf";
}

type SummaryFile = {
  modifiedAt: Date;
  driveCreatedAt?: Date | null;
  present: boolean;
  /** 完了した印刷の記録だけを渡す */
  prints: { startedAt: Date; endedAt: Date | null; undated: boolean }[];
};

/** 一覧と詳細の「印刷済み」。手のチェックが無くても、完了した記録があれば印刷済み */
export function isPrinted(checked: boolean, finishedCount: number) {
  return checked || finishedCount > 0;
}

/** リスト表示に出す値。作成日・更新日はドライブに現存するファイルから取り、無ければ消えたファイルから。 */
export function summarizeFiles(files: SummaryFile[]) {
  const latest = (dates: Date[]) =>
    dates.length ? new Date(Math.max(...dates.map((date) => date.getTime()))) : null;
  const prints = files.flatMap((file) => file.prints);
  const present = files.filter((file) => file.present);
  const dated = present.length ? present : files;
  return {
    createdAt: latest(dated.map(createdAtOf)),
    // 日付の指定が無い記録の時刻は仮の値なので、回数にだけ数える
    lastPrintedAt: latest(prints.filter((print) => !print.undated).map((print) => print.endedAt ?? print.startedAt)),
    printCount: prints.length,
    updatedAt: latest(dated.map((file) => file.modifiedAt)),
  };
}

/** 現存するものを先に、作成日の新しい順に並べる。 */
export function sortFiles<T extends SourceFile>(files: T[]): T[] {
  return [...files].sort(
    (a, b) =>
      Number(b.present) - Number(a.present) ||
      createdAtOf(b).getTime() - createdAtOf(a).getTime() ||
      b.id - a.id,
  );
}

export type WorkSort = "created" | "name";

/** 一覧の並べ替え。作成日が無い（ファイルが無い）作品は、作成日順では最後。 */
export function sortWorks<T extends { id: number; name: string; createdAt: number | null }>(
  works: T[],
  sort: WorkSort,
): T[] {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, "ja", { numeric: true }) || a.id - b.id;
  return [...works].sort(
    sort === "name" ? byName : (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || byName(a, b),
  );
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export type WorkFields = {
  name: string;
  category: string;
  purpose: string | null;
  dimensions: string | null;
  buildsUrl: string | null;
  memo: string | null;
  printed: boolean;
};

export class WorkError extends Error {}

/** 編集フォームの値を確かめる。空欄は null にする。 */
export function parseWorkFields(get: (key: string) => unknown): WorkFields {
  const text = (key: string, label: string, max: number) => {
    const value = String(get(key) ?? "").trim();
    if (value.length > max) throw new WorkError(`${label}は${max}文字までです`);
    return value;
  };
  const name = text("name", "作品名", 255);
  if (!name) throw new WorkError("作品名を入力してください");
  const buildsUrl = text("buildsUrl", "3D Buildsのリンク", 2048);
  if (buildsUrl && !/^https?:\/\//i.test(buildsUrl)) {
    throw new WorkError("3D Buildsのリンクは http:// か https:// で始めてください");
  }
  return {
    name,
    category: text("category", "分類", 255),
    purpose: text("purpose", "用途", 5000) || null,
    dimensions: text("dimensions", "寸法", 255) || null,
    buildsUrl: buildsUrl || null,
    memo: text("memo", "メモ", 5000) || null,
    printed: Boolean(get("printed")),
  };
}

type Mergeable = Pick<WorkFields, "purpose" | "dimensions" | "buildsUrl" | "memo" | "printed">;

/** 統合で残る作品の値。残る側を優先し、空欄だけを消える側で補う。 */
export function mergeFields(target: Mergeable, source: Mergeable): Mergeable {
  return {
    purpose: target.purpose || source.purpose,
    dimensions: target.dimensions || source.dimensions,
    buildsUrl: target.buildsUrl || source.buildsUrl,
    memo: target.memo || source.memo,
    printed: target.printed || source.printed,
  };
}

/** 詳細を開いたときに3Dで出すファイル。G-codeだけのことがあるスライス済みは後回しにする。 */
export function pickViewFile<T extends SourceFile & { sliced: boolean | null }>(files: T[]): T | null {
  return pickThumbnailSource(files.filter((file) => file.sliced !== true)) ?? pickThumbnailSource(files);
}
