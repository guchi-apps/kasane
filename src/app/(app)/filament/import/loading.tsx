import { Bone, CARD, Loading } from "../../skeleton";

export default function FilamentImportLoading() {
  return (
    <Loading>
      <div className="mx-auto max-w-3xl">
        <p className="text-sm text-slate-600">← フィラメント</p>
        <p className="mt-2 text-xl font-bold">クラシオのデータを取り込む</p>
        <Bone className="mt-3 h-4" />
        <Bone className="mt-2 h-4 w-3/4" />
        <div className={`mt-4 ${CARD}`}>
          <Bone className="h-24" />
          <Bone className="h-10 w-32" />
        </div>
      </div>
    </Loading>
  );
}
