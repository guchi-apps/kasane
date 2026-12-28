"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { runImport } from "@/lib/drive/run-import";

export async function importFromDrive() {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return;
  await runImport(prisma);
  revalidatePath("/settings");
}
