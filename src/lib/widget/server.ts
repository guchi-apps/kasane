import { prisma } from "@/lib/db";
import { createWidgetTokens } from "./tokens.ts";

export const widgetTokens = createWidgetTokens(prisma);
