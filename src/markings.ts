import * as db from './db';
import { saveFile } from './files';
import { useStore } from './store';
import { layerOf, layersOf, uid, type Bookmark, type Item, type JumpLink, type Place, type Score } from './types';

/** A file of markings only, to send to someone who has the same PDF (a stand partner, a student). */
interface MarkingsFile {
  app: 'volti-markings';
  version: 1;
  scoreName: string;
  pageCount: number;
  /** SHA-256 of the PDF, to warn when the other copy is a different edition. */
  fingerprint: string | null;
  layers: { id: string; name: string }[];
  pages: { page: number; items: Item[] }[];
  bookmarks: Bookmark[];
  links: JumpLink[];
  places?: Place[];
  cutPages?: number[];
}

async function fingerprint(scoreId: string): Promise<string | null> {
  try {
    const bytes = await db.getFile(scoreId);
    if (!bytes || !crypto.subtle) return null;
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

/** Save the markings on the layers that are showing, plus bookmarks, jump links, bars and letters, and cut pages, as a small file. */
export async function shareMarkings(score: Score): Promise<number> {
  const shown = layersOf(score).filter((l) => l.visible);
  const ids = new Set(shown.map((l) => l.id));
  const records = await db.getAllItems(score.id);
  const pages = records
    .map((r) => ({ page: r.page, items: r.items.filter((i) => ids.has(layerOf(i))) }))
    .filter((r) => r.items.length)
    .sort((a, b) => a.page - b.page);
  const file: MarkingsFile = {
    app: 'volti-markings',
    version: 1,
    scoreName: score.name,
    pageCount: score.pageCount,
    fingerprint: await fingerprint(score.id),
    layers: shown.map(({ id, name }) => ({ id, name })),
    pages,
    bookmarks: score.bookmarks,
    links: score.links,
    places: score.places,
    cutPages: score.cutPages,
  };
  await saveFile(new Blob([JSON.stringify(file)], { type: 'application/json' }), `${score.name} - markings.json`);
  return pages.reduce((n, p) => n + p.items.length, 0);
}

export interface ImportResult {
  markings: number;
  layers: string[];
  otherEdition: boolean;
}

/**
 * Add someone else's markings to a score. Each of their layers arrives as a
 * new layer of its own, so it can be hidden or deleted without touching yours.
 */
export async function importMarkings(score: Score, file: File): Promise<ImportResult> {
  let data: MarkingsFile;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('This file is not a Volti markings file.');
  }
  if (data?.app !== 'volti-markings' || !Array.isArray(data.pages)) throw new Error('This file is not a Volti markings file.');
  if (data.pageCount !== score.pageCount) {
    throw new Error(`These markings are for a ${data.pageCount}-page score; this one has ${score.pageCount} pages.`);
  }
  const mine = await fingerprint(score.id);
  const otherEdition = !!(data.fingerprint && mine && data.fingerprint !== mine);

  const s = useStore.getState();
  const map = new Map<string, string>();
  const names: string[] = [];
  for (const layer of data.layers) {
    const name = `${layer.name} (imported)`;
    map.set(layer.id, s.addLayer(score.id, name));
    names.push(name);
  }
  let count = 0;
  for (const { page, items } of data.pages) {
    if (page < 1 || page > score.pageCount) continue;
    const existing = await db.getItems(score.id, page);
    const added = items.map((i) => ({ ...i, id: uid(), layer: map.get(layerOf(i)) ?? map.values().next().value }));
    count += added.length;
    await db.putItems(score.id, page, [...existing, ...added]);
  }
  // Bookmarks and jump links that are not already here.
  const current = useStore.getState().scores[score.id];
  const bookmarks = [...current.bookmarks];
  for (const b of data.bookmarks ?? []) {
    if (!bookmarks.some((x) => x.page === b.page && x.title === b.title)) bookmarks.push({ ...b, id: uid() });
  }
  const links = [...current.links];
  for (const l of data.links ?? []) {
    if (!links.some((x) => x.from.page === l.from.page && Math.hypot(x.from.x - l.from.x, x.from.y - l.from.y) < 4)) links.push({ ...l, id: uid() });
  }
  const places = [...(current.places ?? [])];
  for (const p of data.places ?? []) {
    if (!places.some((x) => x.page === p.page && x.label === p.label)) places.push({ ...p, id: uid() });
  }
  const cutPages = [...new Set([...(current.cutPages ?? []), ...(data.cutPages ?? [])])];
  await db.putScore({ ...useStore.getState().scores[score.id], bookmarks: bookmarks.sort((a, b) => a.page - b.page), links, places, cutPages });
  // Reload so the new markings show.
  await useStore.getState().reloadLibrary();
  return { markings: count, layers: names, otherEdition };
}
