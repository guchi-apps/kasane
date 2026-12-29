/** 縮小済みのJPEGを1枚ずつ送る。失敗したらそこで打ち切り、画面に出す文面を返す。 */
export async function uploadPhotos(printId: number, photos: Blob[]): Promise<string | null> {
  for (const body of photos) {
    try {
      const response = await fetch(`/api/prints/${printId}/photos`, {
        method: "POST",
        headers: { "content-type": "image/jpeg" },
        body,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        return result?.message ?? "写真を保存できませんでした";
      }
    } catch {
      return "写真を送れませんでした。通信を確かめてください";
    }
  }
  return null;
}
