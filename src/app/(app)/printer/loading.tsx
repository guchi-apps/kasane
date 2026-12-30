import { Bone, CARD, Loading } from "../skeleton";

export default function PrinterLoading() {
  return (
    <Loading>
      <p className="page-title">プリンター</p>
      <div className="mt-4 grid items-start gap-x-4 gap-y-6 lg:grid-cols-2">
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
          <p className="text-lg font-bold">フィラメント</p>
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
      </div>
    </Loading>
  );
}
