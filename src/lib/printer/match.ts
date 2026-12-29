/** 印刷のジョブ名と、作品のファイル名を照合する。DBには触らない。 */

/** 拡張子（`.gcode.3mf` を含む）を除き、大文字小文字と正規化の差をなくす。`_v2` などの版は残す。 */
function baseName(name: string): string {
  return name
    .normalize("NFC")
    .trim()
    .replace(/(\.gcode)?\.3mf$|\.(gcode|stl|step|stp|f3d|sldprt|sldasm)$/i, "")
    .toLowerCase();
}

/** 一致が1件だけならそのファイルのID。0件か2件以上なら null。`files` には現存するものだけを渡す。 */
export function matchFile(jobName: string, files: { id: number; path: string }[]): number | null {
  const target = baseName(jobName);
  const found = files.filter((file) => baseName(file.path.slice(file.path.lastIndexOf("/") + 1)) === target);
  return found.length === 1 ? found[0].id : null;
}
