import { after, NextResponse, type NextRequest } from "next/server";
import { printerStore } from "@/lib/printer/server";
import { MAX_JOB_FILAMENT_BYTES, MAX_REPORT_BYTES } from "@/lib/printer/state";
import { checkBearerToken } from "@/lib/printer/token";
import { deliverNotices } from "@/lib/push/server";

/**
 * 収集プログラムからの状態の受け口。`src/proxy.ts` のログインの確認から除外しているので、
 * **ここでトークンを確かめる。**
 */
export async function POST(request: NextRequest) {
  const check = checkBearerToken(request.headers.get("authorization"), process.env.PRINTER_INGEST_TOKEN);
  if (check === "unconfigured") return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (check === "unauthorized") return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  if (Number(request.headers.get("content-length") ?? 0) > 2 * MAX_REPORT_BYTES) {
    return NextResponse.json({ error: "too_large" }, { status: 413 });
  }
  const body: unknown = await request.json().catch(() => null);
  if (!isObject(body) || typeof body.connected !== "boolean") {
    return NextResponse.json({ error: "invalid" }, { status: 422 });
  }
  const { report, job_filament: jobFilament } = body;
  if (report != null && (!isObject(report) || size(report) > MAX_REPORT_BYTES)) {
    return NextResponse.json({ error: "invalid_report" }, { status: 422 });
  }
  if (jobFilament != null && size(jobFilament) > MAX_JOB_FILAMENT_BYTES) {
    return NextResponse.json({ error: "invalid_job_filament" }, { status: 422 });
  }

  try {
    const result = await printerStore.ingest({
      connected: body.connected,
      lastMessageAt: body.last_message_at,
      report: report ?? null,
      jobFilament,
      printKey: body.print_key,
    });
    // 収集側を待たせないように、応答を返してから送る
    after(deliverNotices);
    return NextResponse.json({ status: "ok", ...result });
  } catch (error) {
    // 例外の文面（SQL・接続先など）は応答へ返さない
    console.error("プリンターの状態を保存できませんでした", error);
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function size(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value));
}
