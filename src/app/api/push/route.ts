// 通知を受け取る端末の登録と解除。中身はブラウザの `PushSubscription.toJSON()`。
import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { parseSubscription } from "@/lib/push/notices";
import { pushPublicKey, pushService } from "@/lib/push/server";

const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

async function read(request: NextRequest): Promise<unknown> {
  // application/json は別サイトから事前確認なしには送れない
  if (request.headers.get("content-type") !== "application/json") return null;
  return request.json().catch(() => null);
}

export async function POST(request: NextRequest) {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return fail(401, "unauthorized");
  if (!pushPublicKey()) return fail(503, "not_configured");
  const subscription = parseSubscription(await read(request));
  if (!subscription) return fail(400, "invalid");
  await pushService.subscribe(subscription);
  return new Response(null, { status: 204 });
}

export async function DELETE(request: NextRequest) {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return fail(401, "unauthorized");
  const body = (await read(request)) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint !== "string") return fail(400, "invalid");
  await pushService.unsubscribe(body.endpoint);
  return new Response(null, { status: 204 });
}
