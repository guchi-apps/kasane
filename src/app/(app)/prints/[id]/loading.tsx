import { Bone, CARD, Loading } from "../../skeleton";

export default function PrintLoading() {
  return (
    <Loading>
      <p className="mb-2 text-sm text-slate-600">‹ ホーム</p>
      <div className="grid items-start gap-4 md:grid-cols-2">
        {[0, 1].map((column) => (
          <div key={column} className="space-y-4">
            <div className={CARD}>
              <Bone className="h-5 w-3/5" />
              <Bone className="h-3 w-4/5" />
            </div>
            <div className={CARD}>
              <Bone className="h-4 w-1/4" />
              <Bone className="h-28" />
            </div>
          </div>
        ))}
      </div>
    </Loading>
  );
}
