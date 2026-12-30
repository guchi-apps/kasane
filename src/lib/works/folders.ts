// 作品の一覧に出す、分類（直下のフォルダ）より下の階層。ファイルの場所から組み立てる。

/**
 * 作品があるフォルダ（分類からの相対。分類の直下は空文字）。現存するファイルを優先する。
 * 画面で分類を直してドライブの場所と食い違う作品は、直した分類の直下に置く。
 */
export function foldersOf(category: string, files: { path: string; present: boolean }[]): string[] {
  const present = files.filter((file) => file.present);
  const folders = (present.length ? present : files).map((file) => {
    const segments = file.path.normalize("NFC").split("/").slice(0, -1);
    return segments[0] === category ? segments.slice(1).join("/") : "";
  });
  return folders.length ? [...new Set(folders)] : [""];
}

const isUnder = (folder: string, current: string) =>
  current === "" || folder === current || folder.startsWith(`${current}/`);

/**
 * 開いている場所の中身。`folders` は1つ下のフォルダ（中の作品数は下の階層も含む）、
 * `works` はその場所に直接ある作品。`flat`（検索・絞り込み中）は、下の階層の作品もまとめて返す。
 */
export function browseFolder<T extends { folders: string[] }>(works: T[], current: string, flat: boolean) {
  const inside = works.filter((work) => work.folders.some((folder) => isUnder(folder, current)));
  if (flat) return { folders: [], works: inside };
  const counts = new Map<string, number>();
  for (const work of inside) {
    const children = new Set(
      work.folders
        .filter((folder) => folder !== current && isUnder(folder, current))
        .map((folder) => folder.slice(current ? current.length + 1 : 0).split("/")[0]),
    );
    for (const name of children) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return {
    folders: [...counts]
      .sort(([a], [b]) => a.localeCompare(b, "ja", { numeric: true }))
      .map(([name, count]) => ({ name, path: current ? `${current}/${name}` : name, count })),
    works: inside.filter((work) => work.folders.includes(current)),
  };
}
