// 作品のサムネイル。3MFの中の画像を使い、無ければ詳細画面がブラウザで作った画像を保存する。
import { prisma } from "@/lib/db";
import { isStoredFor, pickThumbnailSource, sourceKeyOf, type SourceFile } from "./catalog.ts";
import { fileReaderFor, resetFileReader } from "./source.ts";
import { extract3mfImage } from "./thumbnail-image.ts";

type File = SourceFile & { driveFileId: string; size: bigint };

// 一覧を開くと画像の要求が一度に来る。VPSのメモリに合わせて、取り出しは1つずつにする
const queue = globalThis as unknown as { thumbnailQueue?: Promise<unknown> };

function serially<T>(task: () => Promise<T>): Promise<T> {
  const result = (queue.thumbnailQueue ?? Promise.resolve()).then(task);
  queue.thumbnailQueue = result.catch(() => {});
  return result;
}

/**
 * 今の元ファイルに対するサムネイルを返す。画像が無ければ null。
 * 3MFは取り出した結果（無いことも含む）を保存して、次から読みに行かない。
 */
export async function ensureThumbnail(workId: number, files: File[]): Promise<Uint8Array | null> {
  const file = pickThumbnailSource(files);
  if (!file) return null;
  const key = sourceKeyOf(file);
  return serially(async () => {
    const row = await prisma.workThumbnail.findUnique({ where: { workId } });
    if (row && isStoredFor(row.sourceKey, file)) return row.data.length > 0 ? row.data : null;
    // STLは、詳細画面が描き直した画像を送ってくるまで前の画像を出す
    if (file.type !== "3mf") return row && row.data.length > 0 ? row.data : null;

    let image: Buffer | null;
    try {
      const { reader, size } = fileReaderFor(file);
      image = await extract3mfImage(size ?? Number(file.size), (start, end) =>
        reader.read(file.driveFileId, start, end),
      );
    } catch (error) {
      // 一時的な失敗は保存しない。次の表示でやり直す
      console.error(`[thumbnail] 3MFを読めません (${error instanceof Error ? error.name : "unknown"})`);
      resetFileReader();
      return null;
    }
    await saveThumbnail(workId, key, image ?? Buffer.alloc(0));
    return image;
  });
}

export async function saveThumbnail(workId: number, sourceKey: string, image: Uint8Array) {
  const data = { sourceKey, data: new Uint8Array(image) };
  await prisma.workThumbnail.upsert({ where: { workId }, create: { workId, ...data }, update: data });
}
