import { Bone, CARD, Loading } from "../skeleton";

export default function FitsLoading() {
  return (
    <Loading>
      <p className="text-xl font-bold">はめ合い</p>
      <Bone className="mt-2 h-4 w-64" />
      <div className="mt-4 grid items-start gap-4 md:grid-cols-2">
        {[0, 1].map((group) => (
          <div key={group} className={CARD}>
            <Bone className="h-5 w-1/3" />
            <Bone className="h-4 w-1/2" />
            <Bone className="h-9" />
            <Bone className="h-9" />
          </div>
        ))}
      </div>
    </Loading>
  );
}
