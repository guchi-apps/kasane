import { filamentStore } from "@/lib/filament/server";
import { prisma } from "@/lib/db";
import { createPrinterStore } from "./store.ts";

export const printerStore = createPrinterStore(prisma, filamentStore);
