import { Bone, Loading } from "../../skeleton";

export default function WorksLoading() {
  return (
    <Loading>
      <p className="page-title">作品</p>
      <Bone className="mt-3 h-14 rounded-card" />
      <Bone className="mt-3 h-11" />
      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {Array.from({ length: 10 }, (_, card) => (
          <div key={card} className="overflow-hidden rounded-card bg-white">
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
