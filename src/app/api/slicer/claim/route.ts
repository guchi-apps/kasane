// subpcのスライサーが次の依頼を受け取る口。ログインの確認から除外しているので、ここでトークンを確かめる。
import { NextResponse, type NextRequest } from "next/server";
import { rejectSlicerRequest, sliceStore } from "@/lib/slice/server";
import { sliceResultPath } from "@/lib/slice/slice";
import { printerFileName } from "@/lib/printer/command";

export async function POST(request: NextRequest) {
  const rejected = rejectSlicerRequest(request);
  if (rejected) return rejected;
  const body = (await request.json().catch(() => null)) as { driveReady?: unknown } | null;
  const driveReady = typeof body?.driveReady === "boolean" ? body.driveReady : null;
  const slice = await sliceStore.claim(new Date(), driveReady);
  return NextResponse.json({
    job: slice && {
      id: slice.id,
      attempt: slice.attempt,
      type: slice.file.type,
      md5: slice.sourceMd5,
      material: slice.material,
      support: slice.support,
      count: slice.copies,
      orient: slice.orient,
      driveFileId: slice.driveFileId,
      resultName: printerFileName(sliceResultPath(slice.file.path))?.fileName ?? `slice-${slice.id}.gcode.3mf`,
    },
  });
}
