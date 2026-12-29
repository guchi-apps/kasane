import { Bone, CARD, Loading } from "../skeleton";

export default function FilamentLoading() {
  return (
    <Loading>
      <div className="mx-auto max-w-3xl">
        <p className="text-xl font-bold">フィラメント</p>
        <div className="mt-2 flex flex-col gap-3">
          <Bone className="h-4 w-44" />
          {[0, 1, 2].map((spool) => (
            <div key={spool} className={CARD}>
              <div className="flex items-center gap-3">
                <Bone className="size-8 shrink-0 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Bone className="h-4 w-3/5" />
                  <Bone className="h-3 w-2/5" />
                </div>
                <Bone className="h-8 w-16" />
              </div>
              <Bone className="h-2" />
            </div>
          ))}
        </div>
      </div>
    </Loading>
  );
}
