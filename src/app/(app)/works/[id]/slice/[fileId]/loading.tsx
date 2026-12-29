import { Bone, Loading } from "../../../../skeleton";

export default function PrintLoading() {
  return (
    <Loading>
      <Bone className="h-8 w-40" />
      <Bone className="mt-3 h-56" />
      <Bone className="mt-3 h-40" />
    </Loading>
  );
}
