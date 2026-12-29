// スライスの結果の報告。成功の報告は、ドライブの中身を読んで確かめてから保存する（違えば保存しない）。
import { NextResponse, type NextRequest } from "next/server";
import { rejectSlicerRequest, sliceStore } from "@/lib/slice/server";
import { parseSliceReport, type SliceReport } from "@/lib/slice/slice";
import { loadPrintInfo } from "@/lib/works/load-print-info";
import { PrintInfoError } from "@/lib/works/print-info";

async function verify(report: SliceReport, material: string): Promise<SliceReport> {
  if (!report.ok) return report;
  try {
    const info = await loadPrintInfo({ driveFileId: report.driveFileId, type: "3mf", md5: report.md5 });
    if (info.material === material) return report;
    return { attempt: report.attempt, ok: false, message: "素材が依頼と違う出力になりました" };
  } catch (error) {
    if (!(error instanceof PrintInfoError)) throw error;
    return { attempt: report.attempt, ok: false, message: `スライス結果を確かめられませんでした: ${error.message}`.slice(0, 200) };
  }
}

export async function POST(request: NextRequest, { params }: RouteContext<"/api/slicer/jobs/[id]/result">) {
  const rejected = rejectSlicerRequest(request);
  if (rejected) return rejected;
  const id = Number((await params).id);
  const report = parseSliceReport(await request.json().catch(() => null));
  if (!Number.isSafeInteger(id) || !report) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const slice = await sliceStore.running(id, report.attempt);
  // 依頼し直された後の古い報告は受け付けない。送り直さないように200で返す
  if (!slice) return NextResponse.json({ ok: false });
  return NextResponse.json({ ok: await sliceStore.report(id, await verify(report, slice.material)) });
}
