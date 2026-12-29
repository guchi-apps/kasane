import { parseQuery, querySpools } from "@/lib/aide-data/catalog";
import { respond } from "@/lib/aide-data/respond";
import { filamentStore } from "@/lib/filament/server";

export const POST = (request: Request) =>
  respond(request, async () => {
    const parsed = parseQuery(await request.json().catch(() => null));
    if (!parsed.ok) return { body: { error: parsed.error }, status: parsed.status };
    return { body: querySpools(await filamentStore.read(), parsed.query) };
  });
