import { getFile } from './db';
import { isPdf } from './files';
import { useStore } from './store';

/**
 * PDFs that arrive from outside the app: "Open with Volti" from the file manager (Chrome and Edge
 * on a computer, with Volti installed) and Volti in the share sheet (Android). Safari on iPad
 * offers neither to a web app.
 */

/** Where the service worker keeps shared files until the app is up to take them. Its name is also in sw.template.js. */
const SHARED_CACHE = 'volti-shared';

/** Start listening, once the library has loaded. */
export function receiveFiles() {
  const queue = (window as unknown as { launchQueue?: LaunchQueue }).launchQueue;
  const take = async (handles: { getFile(): Promise<File> }[]) => openReceived(await Promise.all(handles.map((handle) => handle.getFile())));
  queue?.setConsumer((params) => {
    if (params.files?.length) void take([...params.files]);
  });
  const url = new URL(location.href);
  if (url.searchParams.has('shared')) {
    // Off the address, so reloading does not look for the files again.
    history.replaceState(history.state, '', url.pathname + url.hash);
    void takeShared();
  }
}

interface LaunchQueue {
  setConsumer(consumer: (params: { files?: { getFile(): Promise<File> }[] }) => void): void;
}

async function takeShared() {
  if (!('caches' in window)) return;
  const cache = await caches.open(SHARED_CACHE);
  const files: File[] = [];
  for (const request of await cache.keys()) {
    const response = await cache.match(request);
    if (response) {
      const name = decodeURIComponent(response.headers.get('x-name') ?? '') || 'Shared score.pdf';
      files.push(new File([await response.blob()], name, { type: response.headers.get('content-type') ?? 'application/pdf' }));
    }
    await cache.delete(request);
  }
  if (files.length) await openReceived(files);
}

/** Open each PDF: the score already in the library if it is the same file, otherwise a new one. */
export async function openReceived(files: File[]) {
  const s = useStore.getState();
  const pdfs = files.filter(isPdf);
  if (!pdfs.length) {
    s.showToast('Volti opens PDF files only.');
    return;
  }
  const fresh: File[] = [];
  for (const file of pdfs) {
    const same = await sameScore(file);
    if (same) s.openScore(same);
    else fresh.push(file);
  }
  if (fresh.length) await s.importFiles(fresh);
}

/** A score whose stored PDF is byte for byte this file. */
export async function sameScore(file: File): Promise<string | null> {
  const candidates = Object.values(useStore.getState().scores).filter((score) => score.bytes === file.size);
  if (!candidates.length) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  for (const score of candidates) {
    const stored = await getFile(score.id);
    if (stored && equal(new Uint8Array(stored), bytes)) return score.id;
  }
  return null;
}

function equal(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
