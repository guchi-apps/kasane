import { MAX_PHOTO_BYTES } from "@/lib/results/results";

const MAX_EDGE = 1600;

/** 写真を長辺1600pxのJPEGへ描き直す。上限に収まるまで画質を下げる。撮影時の付加情報は残らない。 */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas");
    // 透過の部分が黒くならないようにする
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.8, 0.6, 0.4, 0.2]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob?.type === "image/jpeg" && blob.size <= MAX_PHOTO_BYTES) return blob;
    }
    throw new Error("too large");
  } finally {
    URL.revokeObjectURL(url);
  }
}
