import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getCurrentUser } from "@/lib/auth";
import { findDriveStatus } from "../drive-status";
import { SORT_COOKIE, VIEW_COOKIE } from "../view";
import { findWorks, workCards } from "../work-cards";
import { WorksList } from "../works-list";

export const metadata: Metadata = { title: "作品 | sekiso" };

export default async function WorksPage() {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  const [works, drive, cookieStore] = await Promise.all([findWorks(), findDriveStatus(new Date()), cookies()]);
  const view = cookieStore.get(VIEW_COOKIE)?.value === "list" ? "list" : "grid";
  const sort = cookieStore.get(SORT_COOKIE)?.value === "name" ? "name" : "created";
  return <WorksList works={workCards(works, new Date())} initialView={view} initialSort={sort} drive={drive} />;
}
