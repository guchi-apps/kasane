import { isVerdict, VERDICTS } from "@/lib/results/results";

export function VerdictTag({ verdict }: { verdict: string }) {
  if (!isVerdict(verdict)) return null;
  const [label, tone] = VERDICTS[verdict];
  return <span className={`shrink-0 rounded-full px-3 py-0.5 text-xs font-bold ${tone}`}>{label}</span>;
}
