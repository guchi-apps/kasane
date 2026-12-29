import { sliceStore } from "@/lib/slice/server";
import { slicerState, type SlicerState } from "@/lib/slice/slice";
import { formatAge } from "./printer/format";

const LOOK: Record<SlicerState, { mark: string; text: string; label: string }> = {
  running: { mark: "rounded-full bg-teal-700", text: "text-slate-600", label: "動作中" },
  unready: { mark: "rounded-sm bg-amber-700", text: "text-amber-800", label: "Google認証が未設定" },
  stopped: { mark: "rounded-full border-[3px] border-red-700 bg-white", text: "text-red-800", label: "停止中" },
};

/** subpcのスライサーが動いているか。色だけに頼らず、形と文字でも区別する */
export async function SlicerStatus({ now }: { now: Date }) {
  const slicer = await sliceStore.slicer(now);
  const state = slicerState(slicer, now);
  const { mark, text, label } = LOOK[state];
  const age = slicer.seenAt === null ? null : formatAge(Math.floor((now.getTime() - slicer.seenAt) / 1000));
  return (
    <div className="flex items-center gap-2.5 text-sm">
      <span aria-hidden className={`size-3 shrink-0 ${mark}`} />
      <div>
        <p className="font-bold">スライサー（subpc）</p>
        <p className={text}>
          {label}・{age === null ? "まだ一度も応答がありません" : `最後の応答 ${age}`}
        </p>
      </div>
    </div>
  );
}
