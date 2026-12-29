// ドライブの一覧とDBの内容から、取り込みで何を変えるかを決める。DBもネットワークも触らない。

export type FileType = "sldprt" | "sldasm" | "f3d" | "stl" | "step" | "3mf";

const TYPE_BY_EXTENSION: Record<string, FileType> = {
  sldprt: "sldprt",
  sldasm: "sldasm",
  f3d: "f3d",
  stl: "stl",
  step: "step",
  stp: "step",
  "3mf": "3mf",
};

/** ドライブ側の1ファイル。segments は対象フォルダからのフォルダ名とファイル名。 */
export type DriveEntry = {
  driveFileId: string;
  segments: string[];
  md5: string | null;
  size: number;
  createdAt?: Date | null;
  modifiedAt: Date;
};

export type ExistingWork = {
  id: number;
  name: string;
  category: string;
  nameEdited: boolean;
  categoryEdited: boolean;
};

export type ExistingFile = {
  id: number;
  workId: number;
  driveFileId: string;
  path: string;
  type: string;
  version: string | null;
  md5: string | null;
  size: number;
  modifiedAt: Date;
  driveCreatedAt?: Date | null;
  sliced: boolean | null;
  present: boolean;
};

export type FileData = {
  driveFileId: string;
  path: string;
  type: FileType;
  version: string | null;
  md5: string | null;
  size: number;
  modifiedAt: Date;
  /** ドライブが返さなかったときは項目ごと省き、保存済みの値を消さない */
  driveCreatedAt?: Date;
  present: true;
};

export type NewWork = { key: string; name: string; category: string };

export type ImportPlan = {
  newWorks: NewWork[];
  creates: ({ work: { id: number } | { key: string }; data: FileData })[];
  updates: { id: number; data: FileData; contentChanged: boolean }[];
  missingIds: number[];
  workUpdates: { id: number; name?: string; category?: string }[];
  /** ファイルが加わった・ドライブに再び現れた、もとからある作品 */
  arrivedWorkIds: number[];
  /** スライス済みかを読み直す3MF（driveFileId） */
  sliceChecks: string[];
};

export function fileTypeOf(fileName: string): FileType | null {
  // SolidWorks が開いている間に作る一時ファイルは取り込まない
  if (fileName.startsWith("~$")) return null;
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0) return null;
  return TYPE_BY_EXTENSION[fileName.slice(dot + 1).toLowerCase()] ?? null;
}

/** 拡張子と末尾の `_v2` などを除いた名前と、その版。 */
export function parseFileName(fileName: string): { stem: string; version: string | null } {
  const dot = fileName.lastIndexOf(".");
  // スライス済みの書き出しは `名前.gcode.3mf` になるので、`.gcode` も拡張子として除く
  const base = (dot > 0 ? fileName.slice(0, dot) : fileName)
    .replace(/\.gcode$/i, "")
    .normalize("NFC")
    .trim();
  const match = /^(.*?)[ _-]+[vV](\d+(?:\.\d+)*)$/.exec(base);
  if (!match || !match[1]) return { stem: base, version: null };
  return { stem: match[1], version: `v${match[2]}` };
}

function describe(path: string) {
  const segments = path.split("/");
  const category = segments.length > 1 ? segments[0].normalize("NFC") : "";
  const { stem, version } = parseFileName(segments[segments.length - 1]);
  return { category, stem, version, key: `${category}\0${stem}`.toLowerCase() };
}

/** 名前に "/" を含むと区切りと混ざるため、全角へ置き換える。 */
export function joinPath(segments: string[]): string {
  return segments.map((segment) => segment.replaceAll("/", "／")).join("/");
}

export function planImport(
  works: ExistingWork[],
  files: ExistingFile[],
  entries: DriveEntry[],
): ImportPlan {
  const targets = entries
    .map((entry) => {
      const path = joinPath(entry.segments);
      return { entry, path, type: fileTypeOf(entry.segments[entry.segments.length - 1]) };
    })
    .filter((target): target is typeof target & { type: FileType } => target.type !== null)
    .sort((a, b) => a.path.localeCompare(b.path) || a.entry.driveFileId.localeCompare(b.entry.driveFileId));

  // 1. ファイルIDで対応づける。移動や改名はここで追える。
  const byDriveId = new Map(files.map((file) => [file.driveFileId, file]));
  const matches = new Map<string, ExistingFile>();
  const used = new Set<number>();
  for (const { entry } of targets) {
    const file = byDriveId.get(entry.driveFileId);
    if (!file) continue;
    matches.set(entry.driveFileId, file);
    used.add(file.id);
  }

  // 2. 作り直されたファイル（IDが変わった）は、中身のハッシュ、次いで相対パスで照合する。
  //    元のIDがドライブに残っているものは、上で使用済みになっている。
  const reattach = (same: (file: ExistingFile, target: (typeof targets)[number]) => boolean) => {
    for (const target of targets) {
      if (matches.has(target.entry.driveFileId)) continue;
      const candidates = files.filter((file) => !used.has(file.id) && same(file, target));
      const chosen = candidates.find((file) => file.path === target.path) ?? candidates[0];
      if (!chosen) continue;
      matches.set(target.entry.driveFileId, chosen);
      used.add(chosen.id);
    }
  };
  reattach(
    (file, { entry, type }) =>
      entry.md5 !== null && entry.size > 0 && file.md5 === entry.md5 && file.type === type,
  );
  reattach((file, { path }) => file.path === path);

  const plan: ImportPlan = {
    newWorks: [],
    creates: [],
    updates: [],
    missingIds: files.filter((file) => file.present && !used.has(file.id)).map((file) => file.id),
    workUpdates: [],
    arrivedWorkIds: [],
    sliceChecks: [],
  };

  // 取り込み後の「作品ごとのファイル」。新しいファイルの行き先と、作品名の追従に使う。
  const filesByWork = new Map<number, { path: string; present: boolean }[]>();
  const addToWork = (workId: number, path: string, present: boolean) => {
    const list = filesByWork.get(workId) ?? [];
    list.push({ path, present });
    filesByWork.set(workId, list);
  };
  for (const file of files) {
    if (!used.has(file.id)) addToWork(file.workId, file.path, false);
  }

  const toData = ({ entry, path, type }: (typeof targets)[number]): FileData => ({
    driveFileId: entry.driveFileId,
    path,
    type,
    version: describe(path).version,
    md5: entry.md5,
    size: entry.size,
    modifiedAt: entry.modifiedAt,
    ...(entry.createdAt && { driveCreatedAt: entry.createdAt }),
    present: true,
  });

  const arrived = new Set<number>();
  const fresh: (typeof targets)[number][] = [];
  for (const target of targets) {
    const file = matches.get(target.entry.driveFileId);
    if (!file) {
      fresh.push(target);
      continue;
    }
    const data = toData(target);
    addToWork(file.workId, data.path, true);
    if (!file.present) arrived.add(file.workId);
    const contentChanged = file.md5 !== data.md5 || file.size !== data.size || file.type !== data.type;
    const changed =
      contentChanged ||
      !file.present ||
      file.driveFileId !== data.driveFileId ||
      file.path !== data.path ||
      file.modifiedAt.getTime() !== data.modifiedAt.getTime() ||
      (data.driveCreatedAt !== undefined && file.driveCreatedAt?.getTime() !== data.driveCreatedAt.getTime());
    if (changed) plan.updates.push({ id: file.id, data, contentChanged });
    if (data.type === "3mf" && (contentChanged || file.sliced === null)) {
      plan.sliceChecks.push(data.driveFileId);
    }
  }

  // 3. 新しいファイルは、作品の表示名ではなく「同じ分類・名前のファイルが属する作品」へ入れる。
  //    画面で作品名を直したり作品を統合したりしても、後から足した版が同じ作品に入る。
  const counts = new Map<string, Map<number, number>>();
  for (const [workId, list] of filesByWork) {
    for (const { path } of list) {
      const { key } = describe(path);
      const perWork = counts.get(key) ?? new Map<number, number>();
      perWork.set(workId, (perWork.get(workId) ?? 0) + 1);
      counts.set(key, perWork);
    }
  }
  const newKeys = new Set<string>();
  for (const target of fresh) {
    const { key, stem, category } = describe(target.path);
    const data = toData(target);
    const best = [...(counts.get(key) ?? [])].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    if (best) {
      addToWork(best[0], data.path, true);
      arrived.add(best[0]);
      plan.creates.push({ work: { id: best[0] }, data });
    } else {
      if (!newKeys.has(key)) {
        newKeys.add(key);
        plan.newWorks.push({ key, name: stem, category });
      }
      plan.creates.push({ work: { key }, data });
    }
    if (data.type === "3mf") plan.sliceChecks.push(data.driveFileId);
  }

  plan.arrivedWorkIds = [...arrived];

  // 4. 画面で直していない作品名・分類は、ドライブ側の改名・移動に追従する。
  //    現存するファイルで値が割れるとき（一部だけ改名した等）は変えない。
  for (const work of works) {
    const current = (filesByWork.get(work.id) ?? []).filter((file) => file.present);
    if (current.length === 0) continue;
    const described = current.map((file) => describe(file.path));
    const agreed = (values: string[]) => (values.every((value) => value === values[0]) ? values[0] : null);
    const name = agreed(described.map((item) => item.stem));
    const category = agreed(described.map((item) => item.category));
    const update: ImportPlan["workUpdates"][number] = { id: work.id };
    if (!work.nameEdited && name !== null && name !== work.name) update.name = name;
    if (!work.categoryEdited && category !== null && category !== work.category) update.category = category;
    if (update.name !== undefined || update.category !== undefined) plan.workUpdates.push(update);
  }

  return plan;
}
