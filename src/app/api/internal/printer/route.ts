import { respond } from "@/lib/aide-data/respond";
import { printerStore } from "@/lib/printer/server";
import { buildReadResponse } from "@/lib/printer/state";

export const GET = (request: Request) =>
  respond(request, async () => ({ body: buildReadResponse(await printerStore.read(), new Date()) }));
