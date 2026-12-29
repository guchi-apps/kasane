/** 読み込み中の枠。各画面の `loading.tsx` が、実際の画面と同じ並びで置く */
export function Bone({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`rounded-md bg-slate-200 motion-safe:animate-pulse ${className}`} />;
}

export function Loading({ children }: { children: React.ReactNode }) {
  return (
    <div aria-busy="true">
      <p role="status" className="sr-only">
        読み込み中
      </p>
      {children}
    </div>
  );
}

export const CARD = "space-y-3 rounded-lg border border-slate-200 bg-white p-4";
