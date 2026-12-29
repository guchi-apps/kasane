import { filamentStore } from "@/lib/filament/server";
import { prisma } from "@/lib/db";
import { createCommandStore } from "./command-store.ts";
import { createPrinterStore } from "./store.ts";

export const printerStore = createPrinterStore(prisma, filamentStore);
export const commandStore = createCommandStore(prisma, filamentStore, printerStore.read);
