import { isOutcome, OUTCOMES } from "@/lib/results/results";

/** 出来の印。未記入・「記録しない」では何も出さない */
export function OutcomeTag({ outcome }: { outcome: string | null }) {
  if (!isOutcome(outcome)) return null;
  const [label, tone] = OUTCOMES[outcome];
  return <span className={`shrink-0 rounded-full px-3 py-0.5 text-xs font-bold ${tone}`}>{label}</span>;
}
