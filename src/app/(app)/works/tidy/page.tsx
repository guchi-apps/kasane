import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth";
import { formatSize, sortFiles, VIEWABLE_TYPES } from "@/lib/works/catalog";
import { discardNotes } from "@/lib/works/keep";
import { WorksListLink } from "../list-link";
import { findWorks, workCards } from "../work-cards";
import { TidyList, type TidyWork } from "./tidy-list";

export const metadata: Metadata = { title: "作品の整理 | sekiso" };

export default async function TidyPage() {
  const current = await getCurrentUser();
  if (current.status !== "authenticated") return null;

  const works = await findWorks();
  const cards = new Map(workCards(works, new Date()).map((card) => [card.id, card]));
  const rows = works
    .map((work): TidyWork => {
      const present = sortFiles(work.files.filter((file) => file.present));
      return {
        ...cards.get(work.id)!,
        size: formatSize(present.reduce((total, file) => total + Number(file.size), 0)),
        viewable: present.some((file) => VIEWABLE_TYPES.includes(file.type)),
        files: present.map((file) => ({
          id: file.id,
          path: file.path,
          url: `https://drive.google.com/file/d/${encodeURIComponent(file.driveFileId)}/view`,
        })),
        notes: discardNotes(work, works),
      };
    })
    // 関係のある作品が近くに並ぶように、分類と名前の順にする
    .sort((a, b) => a.category.localeCompare(b.category, "ja") || a.name.localeCompare(b.name, "ja", { numeric: true }));

  return (
    <>
      <p className="mb-2 text-sm">
        <WorksListLink />
      </p>
      <h1 className="text-xl font-bold">作品の整理</h1>
      <TidyList works={rows} />
    </>
  );
}
