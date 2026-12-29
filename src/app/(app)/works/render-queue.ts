// 一覧で画像の無い作品を、ブラウザで1件ずつ描く順番待ち。描いた画像はサーバーへ保存する。
export type DrawJob = { workId: number; fileId: number; type: string; fileKey: string };
export type Drawing = { state: "drawing" } | { state: "done"; url: string } | { state: "failed" };

// 画面を移っても、描いた画像と失敗した記録は残して、同じファイルを読み直さない
const results = new Map<string, Drawing>();
const waiting = new Map<string, DrawJob>();
const listeners = new Set<() => void>();
let current: AbortController | null = null;

export const keyOf = (job: DrawJob) => `${job.workId}:${job.fileKey}`;
export const drawingOf = (key: string) => results.get(key);

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function set(key: string, value: Drawing | null) {
  if (value) results.set(key, value);
  else results.delete(key);
  for (const listener of listeners) listener();
}

async function draw(job: DrawJob, signal: AbortSignal) {
  const { parseModel, drawThumbnail } = await import("@/components/model-scene");
  const response = await fetch(`/api/files/${job.fileId}`, { signal });
  if (!response.ok) throw new Error(`ファイルを取得できません (${response.status})`);
  const model = await parseModel(job.type, await response.arrayBuffer(), signal);
  signal.throwIfAborted();
  const image = await drawThumbnail(model);
  if (!image) throw new Error("画像を作れません");
  return image;
}

async function run() {
  if (current) return;
  for (;;) {
    const next = waiting.entries().next().value;
    if (!next) return;
    const [key, job] = next;
    const controller = new AbortController();
    current = controller;
    set(key, { state: "drawing" });
    try {
      const image = await draw(job, controller.signal);
      set(key, { state: "done", url: URL.createObjectURL(image) });
      waiting.delete(key);
      const target = `/api/works/${job.workId}/thumbnail?file=${encodeURIComponent(job.fileKey)}`;
      // 保存に失敗しても表示はできる。次に開いたときに描き直す
      await fetch(target, { method: "POST", body: image }).catch(() => {});
    } catch (error) {
      if (controller.signal.aborted) {
        set(key, null);
      } else {
        console.error(error);
        set(key, { state: "failed" });
        waiting.delete(key);
      }
    } finally {
      current = null;
    }
  }
}

/** 順番待ちに入れる。戻り値を呼ぶと取り消す（描いている途中のものは最後まで描く）。 */
export function requestDrawing(job: DrawJob) {
  const key = keyOf(job);
  const state = results.get(key)?.state;
  if (state !== "done" && state !== "failed") {
    waiting.set(key, job);
    void run();
  }
  return () => void waiting.delete(key);
}

/** 描いている途中のものをやめる。 */
export const stopDrawing = () => current?.abort();
