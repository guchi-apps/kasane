/**
 * AIDEの汎用の読み取り道具へ出す目録と取得。読み取り専用。
 * 契約は guchi-apps/aide の `docs/app-data-contract.md`。情報名と項目はクラシオの `filament_spools` と同じ。
 */
import { buildViews, MATERIALS, type FilamentDocument } from "../filament/calc.ts";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

const field = (name: string, description: string) => ({ name, description });

export const SOURCES = [
  {
    name: "filament_spools",
    description:
      "3Dプリンターのフィラメント（スプール）の在庫と残量。手持ちの色・素材・残量を確かめて、" +
      "3Dプリントするモデルを考えるときに使う。使用中・在庫の順（使い切りは末尾）。使い切りは指定しなければ含めない",
    params: [
      {
        name: "material",
        type: "string",
        description: "素材。指定しなければすべて",
        required: false,
        enum: [...MATERIALS],
      },
      {
        name: "includeArchived",
        type: "boolean",
        description: "true なら使い切りのスプールも含める",
        required: false,
      },
    ],
    fields: [
      field("name", "スプールの名前"),
      field("material", "素材"),
      field("color", "色（#RRGGBB）。未設定は null"),
      field("purchasedOn", "購入日（YYYY-MM-DD）。未設定は null"),
      field("netG", "初期のフィラメント量（g）"),
      field("remainingG", "残量（g）"),
      field("remainingPercent", "残量の割合（%）"),
      field("level", "残量の状態。ok は十分、low は残りわずか、empty は空"),
      field("lastWeighedOn", "残量の基準にしている計量の日（YYYY-MM-DD）。計量が無ければ null"),
      field("active", "プリンターで使用中なら true"),
      field("archived", "使い切りなら true"),
      field("memo", "メモ（印刷温度・乾燥条件・型番など）。無ければ空文字"),
    ],
  },
];

export const CATALOG = { version: 1, sources: SOURCES };

export type SpoolQuery = { material?: string; includeArchived?: boolean; limit: number };
type Parsed = { ok: true; query: SpoolQuery } | { ok: false; status: 400 | 404; error: string };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const bad = (error: string): Parsed => ({ ok: false, status: 400, error });

export function parseQuery(body: unknown): Parsed {
  if (!isObject(body) || typeof body.source !== "string") return bad("source を指定してください");
  if (body.source !== "filament_spools") return { ok: false, status: 404, error: "目録に無い情報です" };
  const params = body.params ?? {};
  if (!isObject(params)) return bad("params はオブジェクトで指定してください");
  const { material, includeArchived, ...unknown } = params;
  if (Object.keys(unknown).length > 0) return bad("目録に無い条件があります");
  if (material !== undefined && !MATERIALS.some((item) => item === material)) return bad("条件 material の値が違います");
  if (includeArchived !== undefined && typeof includeArchived !== "boolean") {
    return bad("条件 includeArchived の型が違います");
  }
  const limit = body.limit ?? DEFAULT_LIMIT;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    return bad(`limit は1〜${MAX_LIMIT}で指定してください`);
  }
  return { ok: true, query: { material: material as string | undefined, includeArchived, limit } };
}

export function querySpools(document: FilamentDocument, { material, includeArchived, limit }: SpoolQuery) {
  const items = buildViews(document)
    .sort((a, b) => Number(a.archived) - Number(b.archived) || Number(b.active) - Number(a.active))
    .filter((spool) => (includeArchived || !spool.archived) && (!material || spool.material === material))
    .map((spool) => ({
      name: spool.name,
      material: spool.material,
      color: spool.color,
      purchasedOn: spool.purchasedOn,
      netG: spool.netG,
      remainingG: spool.remainingG,
      remainingPercent: spool.percent,
      level: spool.level,
      lastWeighedOn: spool.base.date,
      active: spool.active,
      archived: spool.archived,
      memo: spool.memo,
    }));
  return { items: items.slice(0, limit), hasMore: items.length > limit };
}

/** 全テーブルを目録へ出すか、出さない理由か。**テーブルを足したらここも直す**（漏れるとテストが落ちる） */
export const TABLE_EXPOSURE: Record<string, { expose: string[] } | { hidden: string }> = {
  AppSetting: { expose: ["filament_spools"] }, // 出すのは使用中のスプールだけ
  FilamentSpool: { expose: ["filament_spools"] },
  FilamentWeighing: { expose: ["filament_spools"] },
  FilamentUsage: { expose: ["filament_spools"] },
  Work: { hidden: "作品の情報。AIDEから聞く用途がまだ無い" },
  WorkThumbnail: { hidden: "画像データ" },
  WorkFile: { hidden: "ドライブのファイルIDとパスを含む" },
  Print: { hidden: "印刷の履歴。いまの状態は /api/internal/printer で返す" },
  PrintPhoto: { hidden: "画像データ" },
  PrintFit: { hidden: "はめ合いの記録。画面を無くし、過去の内容だけが残る" },
  PrintNotice: { hidden: "通知の送信の控え" },
  PrintCommand: { hidden: "印刷の開始・停止の指示。AIDEには操作の口も履歴も出さない" },
  Slice: { hidden: "スライスの依頼と結果。ドライブのファイルIDを含む" },
  PushSubscription: { hidden: "端末の通知先と鍵を含む" },
  WidgetToken: { hidden: "ウィジェットの鍵のハッシュとメールアドレスを含む" },
};
