import { Bone, CARD, Loading } from "../../skeleton";

export default function WorkLoading() {
  return (
    <Loading>
      <p className="mb-2 text-sm text-slate-600">‹ 作品一覧</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Bone className="h-7 w-52" />
        <Bone className="h-9 w-40" />
      </div>
      <div className="mt-3 grid items-start gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Bone className="-mx-4 h-[22rem] rounded-none md:mx-0 md:h-[32rem] md:rounded-xl" />
        <div className="space-y-3">
          <div className={CARD}>
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="flex gap-3">
                <Bone className="h-4 w-20" />
                <Bone className="h-4 w-3/5" />
              </div>
            ))}
          </div>
          <div className={CARD}>
            <p className="text-sm font-bold">ファイル</p>
            <Bone className="h-4 w-4/5" />
            <Bone className="h-3 w-1/2" />
          </div>
        </div>
      </div>
      <div className={`mt-4 ${CARD}`}>
        <p className="font-bold">印刷の履歴</p>
        <Bone className="h-4 w-2/3" />
        <Bone className="h-3 w-2/5" />
      </div>
    </Loading>
  );
}
