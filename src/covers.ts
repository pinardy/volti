import { deleteValue, getValue, setValue } from './db';
import { isDocOpen, releaseDoc, renderPageToCanvas } from './pdf';
import { useStore } from './store';

/**
 * First-page covers for the library. Each is drawn once, then kept in the
 * key-value store so later visits show it without opening the PDF again.
 */
type Stored = { rev: number; url: string };

const memory = new Map<string, string>();
let queue: Promise<unknown> = Promise.resolve();

const key = (scoreId: string, rev: number) => `${scoreId}:${rev}`;

export const cachedCover = (scoreId: string, rev: number) => memory.get(key(scoreId, rev));

export function loadCover(scoreId: string, rev: number): Promise<string> {
  const hit = memory.get(key(scoreId, rev));
  if (hit) return Promise.resolve(hit);
  // One at a time, so a large library does not open dozens of PDFs at once.
  const task = queue.then(async () => {
    const again = memory.get(key(scoreId, rev));
    if (again) return again;
    const stored = await getValue<Stored>(`cover:${scoreId}`);
    let url = stored?.rev === rev ? stored.url : '';
    if (!url) {
      const wasOpen = isDocOpen(scoreId);
      const canvas = await renderPageToCanvas(scoreId, 1, 240);
      url = canvas.toDataURL('image/jpeg', 0.8);
      canvas.width = canvas.height = 0;
      // Close the PDF again unless something else opened it, or it was opened as a tab meanwhile.
      if (!wasOpen && !useStore.getState().tabs.includes(scoreId)) releaseDoc(scoreId);
      void setValue(`cover:${scoreId}`, { rev, url } satisfies Stored);
    }
    memory.set(key(scoreId, rev), url);
    return url;
  });
  queue = task.catch(() => {});
  return task;
}

export function forgetCover(scoreId: string) {
  for (const k of [...memory.keys()]) if (k.startsWith(`${scoreId}:`)) memory.delete(k);
  void deleteValue(`cover:${scoreId}`);
}
