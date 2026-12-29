import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { checkBearerToken } from "@/lib/printer/token";
import { createSliceStore } from "./store.ts";

export const sliceStore = createSliceStore(prisma);

/** subpcの受け口の認証。収集とは別のトークンを使う。通ったら null */
export function rejectSlicerRequest(request: Request): NextResponse | null {
  const check = checkBearerToken(request.headers.get("authorization"), process.env.SLICER_TOKEN);
  if (check === "unconfigured") return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (check === "unauthorized") return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return null;
}
