/**
 * エラーコードの意味と対処。ホームと通知で同じものを使う。
 *
 * 意味は Bambu Lab が公開しているA1 mini向けの説明（`e.bambulab.com/query.php?lang=ja&d=030`。
 * 2026-12-26版）で確かめ、**文章は写さず書き直している**。表に無いコードは説明を出さない
 * （推測で足さない。同じコードでも機種によって意味が違う）。
 * 対象は外付けスプールの1色印刷で起こりやすいもの。
 */
export type ErrorGuide = {
  /** 1行の説明。通知の本文にも入る */
  summary: string;
  steps: string[];
  /** 対処で熱い部分に触れるおそれがあるとき */
  caution?: string;
};

const HOT_NOZZLE = "ノズルは高温です。素手で触れないでください。";
const HOT_BED = "ベッドが熱いことがあります。冷めてから触れてください。";
const RESUME = "直せたら、本体かBambu Handyで「再開」";

const nozzleCheck: ErrorGuide = {
  summary: "ノズルからフィラメントが出ているか確認してください",
  steps: [
    "ノズルの先を見る",
    "出ていれば、本体かBambu Handyで「完了」（「続行」と出る場合もあります）",
    "出ていなければ、フィラメントを少し押し込んで「再試行」",
  ],
  caution: HOT_NOZZLE,
};
const cutFailed: ErrorGuide = {
  summary: "フィラメントを切れませんでした",
  steps: ["カッターのまわりに、切れ端などが挟まっていないか見る", "本体かBambu Handyで「再試行」"],
  caution: HOT_NOZZLE,
};
const cutterStuck: ErrorGuide = {
  summary: "カッターが戻らなくなっています",
  steps: ["カッターのレバーを引いて、元の位置へ戻す", "本体かBambu Handyで「再試行」または「再開」"],
  caution: HOT_NOZZLE,
};
const pullOut: ErrorGuide = {
  summary: "フィラメントを抜いてください",
  steps: ["スプール側からフィラメントを引き抜く", "消えないときは、押出機の中に折れた切れ端が残っていないか見る"],
  caution: HOT_NOZZLE,
};
const pushIn: ErrorGuide = {
  summary: "フィラメントを奥まで差し込んでください",
  steps: ["PTFEチューブに、それ以上進まなくなるまでフィラメントを押し込む", "本体かBambu Handyで続きを操作する"],
};
const spoolStuck: ErrorGuide = {
  summary: "スプールかフィラメントが引っかかっています",
  steps: ["スプールが軽く回るか、フィラメントが絡んでいないかを見る", RESUME],
};
const runout: ErrorGuide = {
  summary: "フィラメントが切れました",
  steps: ["新しいフィラメントを、本体かBambu Handyの手順で送り込む", "送り込めたら「再開」"],
  caution: HOT_NOZZLE,
};
const clogged: ErrorGuide = {
  summary: "ノズルが詰まっている可能性があります",
  steps: ["造形の乱れとノズルの先を見る", "詰まっていれば、印刷を中止してノズルを掃除する", "問題が無ければ「再開」"],
  caution: HOT_NOZZLE,
};
const coveredOrPlate: ErrorGuide = {
  summary: "ノズルの汚れか、ビルドプレートの置き方を確認してください",
  steps: ["ノズルにフィラメントがまとわり付いていないか見る", "プレートが正しい位置で平らに置かれているか見る", "直せないときは印刷を中止する。直せたら「再開」"],
  caution: HOT_NOZZLE,
};

/** 印刷エラー（`print_error`） */
const PRINT_ERRORS: Record<string, ErrorGuide> = {
  "0300_4006": clogged,
  "0300_8000": {
    summary: "理由が分からないまま一時停止しました",
    steps: ["プリンターと造形に異常が無いか見る", "本体かBambu Handyで「再開」"],
  },
  "0300_8001": { summary: "操作により一時停止しています", steps: ["続けるときは、本体かBambu Handyで「再開」"] },
  "0300_800B": cutterStuck,
  "0300_800C": {
    summary: "モーターの位置ずれを検出しました",
    steps: ["ツールヘッドの動きを妨げる物が無いか、異音がしないかを見る", "造形が横にずれていれば中止する。ずれていなければ「再開」"],
    caution: HOT_NOZZLE,
  },
  "0300_800D": {
    summary: "フィラメントがうまく出ていない可能性があります",
    steps: ["造形に欠けやすき間が無いか見る", "許せる範囲なら「再開」。そうでなければ中止して詰まりを調べる"],
  },
  "0300_8014": coveredOrPlate,
  "0300_8015": runout,
  "0300_8016": clogged,
  "0300_8017": {
    summary: "ベッドの上に異物があります",
    steps: ["ベッドの上を片付ける", RESUME],
    caution: HOT_BED,
  },
  "0300_8019": {
    summary: "ビルドプレートを検出できません",
    steps: ["プレートが置かれているか、浮きや異物が無いかを見る", "ノズルの汚れも見る", RESUME],
    caution: HOT_NOZZLE,
  },
  "07FF_8001": cutFailed,
  "07FF_8002": cutterStuck,
  "07FF_8003": pullOut,
  "07FF_C003": pullOut,
  "07FF_C008": pullOut,
  "07FF_8006": pushIn,
  "07FF_C006": pushIn,
  "07FF_8007": nozzleCheck,
  "07FF_C00A": nozzleCheck,
  "07FF_8010": spoolStuck,
};

/** HMS。印刷エラーとはコードの桁数も意味も別 */
const HMS: Record<string, ErrorGuide> = {
  HMS_0300_1A00_0002_0001: coveredOrPlate,
  HMS_0300_1A00_0002_0002: clogged,
  HMS_07FF_2000_0002_0001: runout,
  HMS_07FF_2000_0002_0002: runout,
  HMS_07FF_2000_0002_0004: pullOut,
  HMS_07FF_6000_0002_0001: spoolStuck,
  HMS_07FF_7000_0002_0003: nozzleCheck,
};

export function guideOf(code: string): ErrorGuide | null {
  const table = code.startsWith("HMS_") ? HMS : PRINT_ERRORS;
  return Object.hasOwn(table, code) ? table[code] : null;
}

/** 同じ説明になるコードは1つにまとめる。説明の無いコードは1件ずつ */
export function groupByGuide(codes: string[]): { guide: ErrorGuide | null; codes: string[] }[] {
  const groups: { guide: ErrorGuide | null; codes: string[] }[] = [];
  for (const code of codes) {
    const guide = guideOf(code);
    const same = guide && groups.find((group) => group.guide === guide);
    if (same) same.codes.push(code);
    else groups.push({ guide, codes: [code] });
  }
  return groups;
}

/** 通知の本文に入れる1件分 */
export function describeErrors(codes: string[]): string[] {
  return groupByGuide(codes).map(({ guide, codes }) =>
    guide ? `${guide.summary}（${codes.join("、")}）` : codes[0],
  );
}
