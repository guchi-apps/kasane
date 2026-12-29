import { IntentLink } from "../../link-pending";

export type WorkPhoto = { id: number; printId: number; caption: string };

/** この作品の実物の写真。押すと、撮った印刷の記録を開く */
export function PhotoGallery({ photos, onRegister }: { photos: WorkPhoto[]; onRegister: () => void }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">
          実物の写真 {photos.length > 0 && <span className="text-xs font-normal text-slate-600">{photos.length}枚</span>}
        </h2>
        <button type="button" onClick={onRegister} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white">
          印刷を登録
        </button>
      </div>
      {photos.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">写真はまだありません。「印刷を登録」か、印刷の履歴の記録画面から追加できます。</p>
      ) : (
        <ul className="mt-2 grid grid-cols-3 gap-2 lg:grid-cols-4">
          {photos.map((photo) => (
            <li key={photo.id} className="min-w-0">
              <IntentLink href={`/prints/${photo.printId}`} place="cover" className="relative block rounded-lg">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/photos/${photo.id}`}
                  alt={`${photo.caption} の写真`}
                  loading="lazy"
                  className="aspect-square w-full rounded-lg object-cover"
                />
              </IntentLink>
              <p className="mt-1 text-xs break-words text-slate-600">{photo.caption}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
