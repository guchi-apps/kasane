// iOSアプリの端末の登録と解除。中身はアプリが返す `{ token, sandbox }`（src/lib/push/native.ts）。
import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { parseApnsDevice } from "@/lib/push/apns";
import { apnsConfigured, pushService } from "@/lib/push/server";

const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

async function handle(request: NextRequest, register: boolean) {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return fail(401, "unauthorized");
  if (register && !apnsConfigured()) return fail(503, "not_configured");
  // application/json は別サイトから事前確認なしには送れない
  const json = request.headers.get("content-type") === "application/json";
  const device = parseApnsDevice(json ? await request.json().catch(() => null) : null);
  if (!device) return fail(400, "invalid");
  await (register ? pushService.subscribe(device) : pushService.unsubscribe(device.endpoint));
  return new Response(null, { status: 204 });
}

export const POST = (request: NextRequest) => handle(request, true);
export const DELETE = (request: NextRequest) => handle(request, false);
