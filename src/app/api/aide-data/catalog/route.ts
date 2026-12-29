import { CATALOG } from "@/lib/aide-data/catalog";
import { respond } from "@/lib/aide-data/respond";

export const GET = (request: Request) => respond(request, async () => ({ body: CATALOG }));
