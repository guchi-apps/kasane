import { NextResponse } from "next/server";
import { checkBearerToken } from "@/lib/printer/token";

/** `src/proxy.ts` のログインの確認から除外した読み取り口の共通処理。**トークンはここで確かめる。** */
export async function respond(request: Request, read: () => Promise<{ body: unknown; status?: number }>) {
  const headers = { "Cache-Control": "no-store" };
  const check = checkBearerToken(request.headers.get("authorization"), process.env.AIDE_DATA_TOKEN);
  if (check === "unconfigured") return NextResponse.json({ error: "not_configured" }, { status: 503, headers });
  if (check === "unauthorized") return NextResponse.json({ error: "unauthorized" }, { status: 401, headers });
  try {
    const { body, status = 200 } = await read();
    return NextResponse.json(body, { status, headers });
  } catch (error) {
    console.error("AIDE向けのデータを読めませんでした", error);
    return NextResponse.json({ error: "internal" }, { status: 500, headers });
  }
}
