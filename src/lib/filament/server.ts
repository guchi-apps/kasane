import { prisma } from "@/lib/db";
import { createFilamentStore } from "./store.ts";

export const filamentStore = createFilamentStore(prisma);
