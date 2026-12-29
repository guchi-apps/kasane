import { Bone, CARD, Loading } from "../skeleton";

export default function HomeLoading() {
  return (
    <Loading>
      <Bone className="h-9 w-52" />
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <div className={CARD}>
          <div className="flex justify-between">
            <Bone className="h-5 w-16 rounded-full" />
            <Bone className="h-3 w-24" />
          </div>
          <Bone className="h-6 w-1/2" />
          <Bone className="h-10" />
        </div>
        <div className={CARD}>
          <p className="font-bold">最近の印刷</p>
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
    </Loading>
  );
}
