import { Bone, Loading } from "../../skeleton";

export default function TidyLoading() {
  return (
    <Loading>
      <p className="mb-2 text-sm text-slate-600">‹ 作品一覧</p>
      <p className="page-title">作品の整理</p>
      <Bone className="mt-2 h-4 w-72 max-w-full" />
      <Bone className="mt-3 h-9 w-80 max-w-full" />
      <div className="mt-3 divide-y divide-slate-200 rounded-card bg-white">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="flex items-center gap-3 p-3">
            <Bone className="size-14 shrink-0" />
            <div className="flex-1 space-y-2">
              <Bone className="h-4 w-1/2" />
              <Bone className="h-3 w-3/4" />
            </div>
            <Bone className="hidden h-11 w-64 sm:block" />
          </div>
        ))}
      </div>
    </Loading>
  );
}
