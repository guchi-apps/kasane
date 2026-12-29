// 作品の仕分け（使う・しまう・消す）。ドライブのファイルは変えず、消すのは利用者がドライブで行う。

export type Keep = "keep" | "shelved" | "discard";

export const KEEPS: [Keep, string][] = [
  ["keep", "使う"],
  ["shelved", "しまう"],
  ["discard", "消す"],
];

/** ホームの一覧に、ふだんは出さない仕分け */
export const HIDDEN_KEEPS: Keep[] = ["shelved", "discard"];

/** 列は文字列なので、知らない値は未整理として扱う */
export const keepOf = (value: unknown): Keep | null => KEEPS.find(([keep]) => keep === value)?.[0] ?? null;

export const isHidden = (keep: Keep | null) => keep !== null && HIDDEN_KEEPS.includes(keep);

/**
 * 統合で残る作品の仕分け。違うときは未整理に戻す。
 * 片方の「消す」を引き継ぐと、選んでいないファイルまで消す対象に出てしまう。
 */
export const mergeKeep = (target: string | null, source: string | null) => (target === source ? target : null);

type KeepWork = {
  id: number;
  name: string;
  keep: string | null;
  setKey: number | null;
  files: { path: string; type: string; present: boolean }[];
};

const topFolder = (path: string) => (path.includes("/") ? path.slice(0, path.indexOf("/")) : "");

/** 消す前に確かめてほしいこと。組立ファイルの中の参照までは読まず、同じフォルダにあるかで判断する。 */
export function discardNotes(work: KeepWork, works: KeepWork[]): string[] {
  const staying = works.filter((other) => other.id !== work.id && other.keep !== "discard");
  const notes: string[] = [];

  const folders = new Set(
    work.files
      .filter((file) => file.present && ["sldprt", "sldasm"].includes(file.type))
      .map((file) => topFolder(file.path)),
  );
  const assembly = staying.find((other) =>
    other.files.some((file) => file.present && file.type === "sldasm" && folders.has(topFolder(file.path))),
  );
  if (assembly) {
    notes.push(
      `同じフォルダに組立ファイル（SLDASM）の「${assembly.name}」があります。部品として使われていると、消したあと組立が開けなくなります。`,
    );
  }

  const partners = staying.filter((other) => work.setKey !== null && other.setKey === work.setKey);
  if (partners.length > 0) {
    notes.push(`セットの「${partners.map((other) => other.name).join("」「")}」は、消す予定ではありません。`);
  }
  return notes;
}
