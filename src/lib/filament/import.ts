/**
 * kurashio から書き出した JSON（`app_settings` の `filament_spools`）の取り込みと照合。
 *
 * 元のIDで照合するので、何度実行しても重複しない。切り替えまでは kurashio が正本のため、
 * ファイルにあるスプールは**ファイルの内容に置き換える**。ファイルに無いスプールは触らない。
 */
import { computeRemaining, isRecord, normalizeDocument, type FilamentDocument } from "./calc.ts";
import { FilamentError } from "./ops.ts";

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new FilamentError(`${label}をJSONとして読めません`);
  }
}

function countEntries(spools: unknown[]): number {
  return spools.reduce<number>((sum, spool) => {
    if (!isRecord(spool)) return sum + 1;
    const length = (value: unknown) => (Array.isArray(value) ? value.length : 0);
    return sum + 1 + length(spool.weighings) + length(spool.usages);
  }, 0);
}

export type ParsedImport = {
  document: FilamentDocument;
  /** 読めずに捨てたスプール・計量・使用量の件数 */
  skipped: number;
};

export function parseImport(text: string): ParsedImport {
  let raw = parseJson(text, "取り込むデータ");
  // `{"filament_spools": …}` や、値がJSON文字列のままの形も受ける
  if (isRecord(raw) && "filament_spools" in raw) raw = raw.filament_spools;
  if (typeof raw === "string") raw = parseJson(raw, "取り込むデータ");
  if (!isRecord(raw) || !Array.isArray(raw.spools)) {
    throw new FilamentError("`filament_spools` の形（`spools` の配列を持つJSON）ではありません");
  }
  // IDが無いと取り込むたびに別のスプールとして増えるので断る
  if (raw.spools.some((spool) => isRecord(spool) && !spool.id)) {
    throw new FilamentError("`id` の無いスプールがあります");
  }
  const document = normalizeDocument(raw);
  const read = document.spools.reduce((sum, spool) => sum + 1 + spool.weighings.length + spool.usages.length, 0);
  return { document, skipped: countEntries(raw.spools) - read };
}

export function applyImport(target: FilamentDocument, source: FilamentDocument) {
  const incoming = new Map(source.spools.map((spool) => [spool.id, spool]));
  const merged = target.spools.map((spool) => incoming.get(spool.id) ?? spool);
  const existing = new Set(target.spools.map((spool) => spool.id));
  target.spools = [...merged, ...source.spools.filter((spool) => !existing.has(spool.id))];

  if (source.activeId !== null) target.activeId = source.activeId;
  else if (target.activeId !== null && incoming.has(target.activeId)) target.activeId = null;
}

export type ComparisonRow = {
  id: string;
  name: string;
  remainingG: number | null;
  percent: number | null;
  /** kurashio が計算した値。照合しない・相手に無いときは null */
  expectedG: number | null;
  expectedPercent: number | null;
  match: boolean | null;
};

/**
 * 取り込むデータから出した残量を、kurashio の `GET /api/filament` の応答と比べる。
 * 応答の値は kurashio 自身の計算なので、移植した計算の誤りはここで食い違いとして出る。
 */
export function compareRemaining(document: FilamentDocument, kurashioResponse: string | null): ComparisonRow[] {
  const expected = new Map<string, { name: string; remainingG: number; percent: number }>();
  if (kurashioResponse !== null) {
    const raw = parseJson(kurashioResponse, "kurashioの応答");
    if (!isRecord(raw) || !Array.isArray(raw.spools)) {
      throw new FilamentError("kurashioの応答は `GET /api/filament` の内容を貼ってください");
    }
    for (const spool of raw.spools) {
      if (!isRecord(spool) || typeof spool.remaining_g !== "number" || typeof spool.percent !== "number") {
        throw new FilamentError("kurashioの応答に残量がありません。`GET /api/filament` の内容を貼ってください");
      }
      expected.set(String(spool.id), {
        name: String(spool.name),
        remainingG: spool.remaining_g,
        percent: spool.percent,
      });
    }
  }

  const rows: ComparisonRow[] = document.spools.map((spool) => {
    const { remainingG, percent } = computeRemaining(spool);
    const other = expected.get(spool.id);
    expected.delete(spool.id);
    return {
      id: spool.id,
      name: spool.name,
      remainingG,
      percent,
      expectedG: other?.remainingG ?? null,
      expectedPercent: other?.percent ?? null,
      match:
        kurashioResponse === null ? null : other?.remainingG === remainingG && other.percent === percent,
    };
  });
  // kurashio にだけあるスプールも不一致として出す
  for (const [id, other] of expected) {
    rows.push({
      id,
      name: other.name,
      remainingG: null,
      percent: null,
      expectedG: other.remainingG,
      expectedPercent: other.percent,
      match: false,
    });
  }
  return rows;
}
