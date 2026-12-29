/** 指示の受け口の認証。状態の送信とは別のトークンを使う。通ったら null */
import { NextResponse } from "next/server";
import { checkBearerToken } from "./token.ts";

export function rejectCommandRequest(request: Request): NextResponse | null {
  const check = checkBearerToken(request.headers.get("authorization"), process.env.PRINTER_COMMAND_TOKEN);
  if (check === "unconfigured") return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (check === "unauthorized") return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return null;
}
