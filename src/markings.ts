import { checkBookmark, checkLayer, checkLink, checkList, checkPage, checkPlace, checkRecord, isFields, leftOut } from './check';
import * as db from './db';
import { saveFile } from './files';
import { useStore } from './store';
import { layerOf, layersOf, uid, type Bookmark, type Item, type JumpLink, type Place, type Score } from './types';

/** The newest kind of markings file this version can read in full. */
const VERSION = 1;

/** A file of markings only, to send to someone who has the same PDF (a stand partner, a student). */
interface MarkingsFile {
  app: 'volti-markings';
  version: typeof VERSION;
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
    version: VERSION,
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
  /** What was left out and why, to add to the message. Empty when everything came across. */
  notes: string;
}

/**
 * Add someone else's markings to a score. Each of their layers arrives as a
 * new layer of its own, so it can be hidden or deleted without touching yours.
 */
export async function importMarkings(score: Score, file: File): Promise<ImportResult> {
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('This file is not a Volti markings file, or it is incomplete.');
  }
  if (!isFields(data) || data.app !== 'volti-markings') throw new Error('This file is not a Volti markings file.');
  const newer = typeof data.version === 'number' && data.version > VERSION;
  if (!Array.isArray(data.pages) || typeof data.pageCount !== 'number') {
    throw new Error(newer ? 'This file was made with a newer version of Volti and cannot be read by this one. Update Volti, then import it again.' : 'This markings file is damaged and cannot be read.');
  }
  if (data.pageCount !== score.pageCount) {
    throw new Error(`These markings are for a ${data.pageCount}-page score; this one has ${score.pageCount} pages.`);
  }
  const mine = await fingerprint(score.id);
  const otherEdition = !!(data.fingerprint && mine && data.fingerprint !== mine);

  const n = score.pageCount;
  const theirs = checkList(data.layers, checkLayer);
  const pages = checkList(data.pages, (p) => checkRecord(p, n));
  const theirBookmarks = checkList(data.bookmarks, checkBookmark(n));
  const theirLinks = checkList(data.links, checkLink(n));
  const theirPlaces = checkList(data.places, checkPlace(n));
  const theirCuts = checkList(data.cutPages, checkPage(n));
  const damaged = [pages, theirBookmarks, theirLinks, theirPlaces, theirCuts].reduce((sum, list) => sum + list.bad, 0) + pages.good.reduce((sum, p) => sum + p.bad, 0);
  const unknown = pages.good.reduce((sum, p) => sum + p.newer.length, 0);
  const markings = pages.good.reduce((sum, p) => sum + p.items.length, 0);

  // Markings that belong to none of the file's layers go on its first one.
  if (!theirs.good.length && markings) theirs.good.push({ id: '', name: 'Markings', visible: true });
  const current = useStore.getState().scores[score.id];
  const layers = [...layersOf(current)];
  const map = new Map<string, string>();
  const names: string[] = [];
  for (const layer of theirs.good) {
    const added = { id: uid(), name: `${layer.name.trim() || 'Markings'} (imported)`, visible: true };
    map.set(layer.id, added.id);
    names.push(added.name);
    layers.push(added);
  }
  const records = new Map((await db.getAllItems(score.id)).map((r) => [r.page, r.items]));
  for (const { page, items } of pages.good) {
    const added = items.map((i) => ({ ...i, id: uid(), layer: map.get(layerOf(i)) ?? map.values().next().value }));
    records.set(page, [...(records.get(page) ?? []), ...added]);
  }
  // Bookmarks and jump links that are not already here.
  const bookmarks = [...current.bookmarks];
  for (const b of theirBookmarks.good) {
    if (!bookmarks.some((x) => x.page === b.page && x.title === b.title)) bookmarks.push({ ...b, id: uid() });
  }
  const links = [...current.links];
  for (const l of theirLinks.good) {
    if (!links.some((x) => x.from.page === l.from.page && Math.hypot(x.from.x - l.from.x, x.from.y - l.from.y) < 4)) links.push({ ...l, id: uid() });
  }
  const places = [...(current.places ?? [])];
  for (const p of theirPlaces.good) {
    if (!places.some((x) => x.page === p.page && x.label === p.label)) places.push({ ...p, id: uid() });
  }
  const cutPages = [...new Set([...(current.cutPages ?? []), ...theirCuts.good])];
  // In one go, so a file that does not fit in storage leaves nothing half added.
  try {
    await db.replaceScores([
      {
        score: { ...current, layers, bookmarks: bookmarks.sort((a, b) => a.page - b.page), links, places, cutPages },
        records: [...records].map(([page, items]) => ({ page, items })),
      },
    ]);
  } catch {
    throw new Error('The markings could not be saved, so none were added. Check that the device has free space.');
  }
  // Reload so the new markings show. Undoing a step from before would take them away again, so those steps go.
  await useStore.getState().reloadLibrary();
  useStore.setState((s) => ({ history: Object.fromEntries(Object.entries(s.history).filter(([id]) => id !== score.id)) }));
  return { markings, layers: names, otherEdition, notes: (newer ? ' The file was made with a newer version of Volti.' : '') + leftOut(damaged, unknown) };
}
