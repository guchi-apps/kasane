import { unzipSync, zipSync } from "three/examples/jsm/libs/fflate.module.js";

/** スライス結果の3MFはツールパスが大半を占める。表示に使わないので、展開せずに落とす */
export function withoutGcode(data: ArrayBuffer): ArrayBuffer {
  const bytes = new Uint8Array(data);
  const isGcode = (name: string) => name.endsWith(".gcode");
  // 名前だけを先に調べる（filter が false の項目は展開されない）。無ければ展開は読み込み側の1回で済む
  let hasGcode = false;
  unzipSync(bytes, {
    filter: (file) => {
      hasGcode ||= isGcode(file.name);
      return false;
    },
  });
  if (!hasGcode) return data;
  return zipSync(unzipSync(bytes, { filter: (file) => !isGcode(file.name) }), { level: 0 }).buffer as ArrayBuffer;
}
