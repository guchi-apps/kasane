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
};

/** サムネイルの元にするファイル。中に画像を持ちうる3MFを優先し、次にSTL。どちらも新しい方。 */
export function pickThumbnailSource<T extends SourceFile>(files: T[]): T | null {
  const latest = (type: string) =>
    files
      .filter((file) => file.present && file.type === type)
      .sort((a, b) => b.modifiedAt.getTime() - a.modifiedAt.getTime() || b.id - a.id)[0];
  return latest("3mf") ?? latest("stl") ?? null;
}

export const sourceKeyOf = (file: Pick<SourceFile, "id" | "md5">) => `${file.id}:${file.md5 ?? ""}`;

/**
 * ブラウザが描いた画像を保存してよいか。3MFは、中に画像が無いと確かめて記録した後だけ
 * （読み取りに失敗しただけのときは、次の表示で3MFを読み直せるように保存しない）。
 */
export function acceptsRendered(
  source: Pick<SourceFile, "id" | "md5" | "type">,
  stored: { sourceKey: string; data: Uint8Array } | null,
): boolean {
  if (stored?.sourceKey === sourceKeyOf(source)) return stored.data.length === 0;
  return source.type !== "3mf";
}

/** 現存するものを先に、新しい順に並べる。 */
export function sortFiles<T extends SourceFile>(files: T[]): T[] {
  return [...files].sort(
    (a, b) =>
      Number(b.present) - Number(a.present) ||
      b.modifiedAt.getTime() - a.modifiedAt.getTime() ||
      b.id - a.id,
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
