import { Bone, CARD, Loading } from "../skeleton";

export default function HomeLoading() {
  return (
    <Loading>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className={CARD}>
          <div className="flex justify-between">
            <Bone className="h-5 w-16 rounded-full" />
            <Bone className="h-3 w-24" />
          </div>
          <Bone className="h-6 w-1/2" />
          <Bone className="h-10" />
          <div className="grid grid-cols-2 gap-2">
            <Bone className="h-12" />
            <Bone className="h-12" />
          </div>
          <Bone className="h-14" />
        </div>
        <div>
          <p className="font-bold">最近の印刷</p>
          <div className={`mt-2 ${CARD}`}>
            {[0, 1, 2].map((row) => (
              <div key={row} className="space-y-2">
                <div className="flex gap-2">
                  <Bone className="h-5 w-12 rounded-full" />
                  <Bone className="h-5 w-1/2" />
                </div>
                <Bone className="h-3 w-3/4" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="mt-6 text-xl font-bold">作品</p>
      <Bone className="mt-3 h-11" />
      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {Array.from({ length: 10 }, (_, card) => (
          <div key={card} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <Bone className="aspect-square rounded-none" />
            <div className="space-y-2 px-2.5 py-2">
              <Bone className="h-4 w-3/4" />
              <Bone className="h-3 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    </Loading>
  );
}
