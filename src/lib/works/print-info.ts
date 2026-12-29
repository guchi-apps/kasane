/** スライス済みの3MFから、印刷の確認に要る内容を読む。全体はダウンロードしない。 */
import { MATERIALS, normalizeMaterial, round1, type Material } from "../filament/calc.ts";
import { readZipDirectory, readZipEntry, type ReadRange } from "../drive/zip-entries.ts";

/** A1 mini の `printer_model_id` */
export const A1_MINI_MODEL = "N1";
const MAX_CONFIG_BYTES = 1024 * 1024;
const MAX_IMAGE_BYTES = 512 * 1024;

export type PrintInfo = {
  plate: number;
  /** スライサーが書いた素材名（収集が転送前に照合する） */
  filamentType: string;
  material: Material;
  usedG: number;
  minutes: number | null;
  /** プレートの画像（data URL） */
  image: string | null;
};

/** 開始できないファイル。メッセージはそのまま画面へ出す */
export class PrintInfoError extends Error {}
/** ドライブを一時的に読めなかったとき。ファイルが悪いとは限らない */
export class PrintInfoUnavailableError extends PrintInfoError {}

const attribute = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? null;

export function parseSliceInfo(xml: string): Omit<PrintInfo, "image"> {
  const plates = xml.match(/<plate>[\s\S]*?<\/plate>/g) ?? [];
  if (plates.length !== 1) throw new PrintInfoError("プレートが1枚のファイルだけ印刷できます");
  const [plate] = plates;
  const metadata = new Map(
    (plate.match(/<metadata\b[^>]*>/g) ?? []).map((tag) => [attribute(tag, "key"), attribute(tag, "value")]),
  );
  if (metadata.get("printer_model_id") !== A1_MINI_MODEL) {
    throw new PrintInfoError("A1 mini 向けにスライスしたファイルではありません");
  }
  const filaments = plate.match(/<filament\b[^>]*>/g) ?? [];
  if (filaments.length !== 1) throw new PrintInfoError("1色のファイルだけ印刷できます");
  const filamentType = attribute(filaments[0], "type") ?? "";
  const usedG = Number(attribute(filaments[0], "used_g"));
  const material = normalizeMaterial(filamentType);
  if (!MATERIALS.includes(material) || material === "その他" || !(usedG > 0)) {
    throw new PrintInfoError("素材か使用量を読み取れないため、印刷できません");
  }
  const seconds = Number(metadata.get("prediction"));
  return {
    plate: Number(metadata.get("index") ?? 1),
    filamentType,
    material,
    usedG: round1(usedG),
    minutes: seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : null,
  };
}

export async function readPrintInfo(size: number, read: ReadRange): Promise<PrintInfo> {
  const entries = await readZipDirectory(size, read);
  const gcodes = entries.flatMap((entry) => /^\/?Metadata\/plate_(\d+)\.gcode$/i.exec(entry.name)?.[1] ?? []);
  const config = entries.find((entry) => /^\/?Metadata\/slice_info\.config$/.test(entry.name));
  if (gcodes.length !== 1 || !config) throw new PrintInfoError("プレートが1枚のスライス済みファイルだけ印刷できます");
  const info = parseSliceInfo((await readZipEntry(config, read, MAX_CONFIG_BYTES)).toString("utf8"));
  if (info.plate !== Number(gcodes[0])) throw new PrintInfoError("プレートの情報がファイル内で一致しません");
  const picture = entries.find((entry) => entry.name.endsWith(`Metadata/plate_${info.plate}.png`));
  // 画像は読めなくても印刷できる
  const image = picture
    ? await readZipEntry(picture, read, MAX_IMAGE_BYTES).then(
        (data) => `data:image/png;base64,${data.toString("base64")}`,
        () => null,
      )
    : null;
  return { ...info, image };
}
