import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Item, Score, Setlist } from './types';

interface VoltiDB extends DBSchema {
  scores: { key: string; value: Score };
  files: { key: string; value: ArrayBuffer };
  annotations: {
    key: [string, number];
    value: { scoreId: string; page: number; items: Item[] };
    indexes: { byScore: string };
  };
  setlists: { key: string; value: Setlist };
  kv: { key: string; value: unknown };
}

/** Kept from the app's working name, Leggio, so libraries saved before the rename still open. */
const DB_NAME = 'leggio';

let dbPromise: Promise<IDBPDatabase<VoltiDB>> | null = null;

function db() {
  dbPromise ??= openDB<VoltiDB>(DB_NAME, 1, {
    upgrade(database) {
      database.createObjectStore('scores', { keyPath: 'id' });
      database.createObjectStore('files');
      const annotations = database.createObjectStore('annotations', { keyPath: ['scoreId', 'page'] });
      annotations.createIndex('byScore', 'scoreId');
      database.createObjectStore('setlists', { keyPath: 'id' });
      database.createObjectStore('kv');
    },
    terminated: reconnect,
  }).catch((error: unknown) => {
    dbPromise = null;
    throw error;
  });
  return dbPromise;
}

/** Open the database afresh the next time it is needed. Tablets sometimes drop the connection while the app is in the background, and it stays broken. */
export function reconnect() {
  const old = dbPromise;
  dbPromise = null;
  void old?.then((database) => database.close()).catch(() => {});
}

/**
 * Read one record, change it and write it back in one transaction, so that windows saving at the same moment
 * cannot undo each other's work. An `edit` that gives undefined removes the record. Gives back what is stored now.
 */
export async function update(store: 'scores' | 'setlists' | 'kv', key: string, edit: (stored: unknown) => unknown): Promise<unknown> {
  const tx = (await db()).transaction(store, 'readwrite');
  // A failure is reported by the lines below. This keeps the browser from reporting it a second time.
  tx.done.catch(() => {});
  const stored: unknown = (await tx.store.openCursor(key))?.value;
  const next = edit(stored);
  if (next === undefined) await tx.store.delete(key);
  else if (next !== stored) await tx.store.put(next as never, store === 'kv' ? key : undefined);
  await tx.done;
  return next;
}

/** The same for the markings on a page. Null when the score has been deleted: its markings are not brought back. */
export async function updateItems(scoreId: string, page: number, edit: (stored: Item[]) => Item[]): Promise<Item[] | null> {
  const tx = (await db()).transaction(['annotations', 'scores'], 'readwrite');
  tx.done.catch(() => {});
  if ((await tx.objectStore('scores').getKey(scoreId)) === undefined) return null;
  const annotations = tx.objectStore('annotations');
  const stored = (await annotations.openCursor([scoreId, page]))?.value.items ?? [];
  const items = edit(stored);
  if (items !== stored) await (items.length ? annotations.put({ scoreId, page, items }) : annotations.delete([scoreId, page]));
  await tx.done;
  return items;
}

export const getScores = async () => (await db()).getAll('scores');
export const getScore = async (id: string) => (await db()).get('scores', id);
export const putScore = async (score: Score) => {
  await (await db()).put('scores', score);
};
export const getFile = async (id: string) => (await db()).get('files', id);
export const putFile = async (id: string, data: ArrayBuffer) => {
  await (await db()).put('files', data, id);
};

export async function deleteScore(id: string) {
  const database = await db();
  const tx = database.transaction(['scores', 'files', 'annotations'], 'readwrite');
  await tx.objectStore('scores').delete(id);
  await tx.objectStore('files').delete(id);
  const keys = await tx.objectStore('annotations').index('byScore').getAllKeys(id);
  await Promise.all(keys.map((key) => tx.objectStore('annotations').delete(key)));
  await tx.done;
}

export async function getItems(scoreId: string, page: number): Promise<Item[]> {
  return (await (await db()).get('annotations', [scoreId, page]))?.items ?? [];
}

export async function putItems(scoreId: string, page: number, items: Item[]) {
  const database = await db();
  if (items.length) await database.put('annotations', { scoreId, page, items });
  else await database.delete('annotations', [scoreId, page]);
}

export async function getAllItems(scoreId: string) {
  return (await db()).getAllFromIndex('annotations', 'byScore', scoreId);
}

export const getSetlists = async () => (await db()).getAll('setlists');
export const getSetlist = async (id: string) => (await db()).get('setlists', id);
export const putSetlist = async (setlist: Setlist) => {
  await (await db()).put('setlists', setlist);
};

export const getValue = async <T,>(key: string) => (await (await db()).get('kv', key)) as T | undefined;
export const setValue = async (key: string, value: unknown) => {
  await (await db()).put('kv', value, key);
};
export const deleteValue = async (key: string) => {
  await (await db()).delete('kv', key);
};

/** Replace every page of markings for a score (after its pages were edited). */
export async function replaceAllItems(scoreId: string, records: { page: number; items: Item[] }[]) {
  const database = await db();
  const tx = database.transaction('annotations', 'readwrite');
  const keys = await tx.store.index('byScore').getAllKeys(scoreId);
  await Promise.all(keys.map((key) => tx.store.delete(key)));
  await Promise.all(records.filter((r) => r.items.length).map((r) => tx.store.put({ scoreId, page: r.page, items: r.items })));
  await tx.done;
}

/**
 * Save whole scores, each with all of its markings and (when given) its PDF, in place of what was stored under the same id.
 * All or nothing: when any of it fails (a crash, no storage left), everything stays as it was, so markings
 * never end up on the pages of another version of the score.
 */
export async function replaceScores(entries: { score: Score; file?: ArrayBuffer; records: { page: number; items: Item[] }[] }[]) {
  const database = await db();
  const tx = database.transaction(['scores', 'files', 'annotations'], 'readwrite');
  const work: Promise<unknown>[] = [tx.done];
  try {
    // Asked for all in one go, as a transaction closes by itself once it is left waiting.
    for (const { score, file, records } of entries) {
      const annotations = tx.objectStore('annotations');
      if (file) work.push(tx.objectStore('files').put(file, score.id));
      work.push(tx.objectStore('scores').put(score));
      // Every page of this score: the keys from [id] up to anything that starts with it.
      work.push(annotations.delete(IDBKeyRange.bound([score.id], [score.id, []])));
      for (const { page, items } of records) if (items.length) work.push(annotations.put({ scoreId: score.id, page, items }));
    }
  } catch (error) {
    tx.abort();
    await Promise.allSettled(work);
    throw error;
  }
  try {
    await Promise.all(work);
  } catch (error) {
    // Storage can run out while the whole is being written: the transaction then carries the reason.
    await Promise.allSettled(work);
    throw tx.error ?? error;
  }
}

/** A score as it is stored: its record, and its markings page by page. */
export interface StoredScore {
  score: Score;
  records: { page: number; items: Item[] }[];
}

/**
 * Put another PDF in a score's place, with what `edit` makes of the record and the markings that are stored
 * at that moment. All or nothing, as above: if the window closes half-way or storage runs out, the old file
 * and its markings are still there. When `edit` throws, nothing is changed either.
 * Gives back what was stored before, the old file with it, and what is stored now. Null when the score is gone.
 */
export async function replaceFile(scoreId: string, file: ArrayBuffer, edit: (stored: StoredScore) => StoredScore): Promise<{ before: StoredScore & { file?: ArrayBuffer }; after: StoredScore } | null> {
  const tx = (await db()).transaction(['scores', 'files', 'annotations'], 'readwrite');
  tx.done.catch(() => {});
  const annotations = tx.objectStore('annotations');
  const [score, old, rows] = await Promise.all([tx.objectStore('scores').get(scoreId), tx.objectStore('files').get(scoreId), annotations.index('byScore').getAll(scoreId)]);
  if (!score) return null;
  const before: StoredScore = { score, records: rows.map(({ page, items }) => ({ page, items })) };
  let after: StoredScore;
  const work: Promise<unknown>[] = [tx.done];
  try {
    after = edit(before);
    // One at a time: when a later one is refused, the earlier ones are in the list to be waited for.
    work.push(tx.objectStore('files').put(file, scoreId));
    work.push(tx.objectStore('scores').put(after.score));
    // Only the pages whose markings are different now are written.
    const was = new Map(before.records.map((r) => [r.page, r.items]));
    const kept = new Set(after.records.filter((r) => r.items.length).map((r) => r.page));
    for (const { page } of before.records) if (!kept.has(page)) work.push(annotations.delete([scoreId, page]));
    for (const { page, items } of after.records) if (items.length && items !== was.get(page)) work.push(annotations.put({ scoreId, page, items }));
  } catch (error) {
    tx.abort();
    await Promise.allSettled(work);
    throw error;
  }
  try {
    await Promise.all(work);
  } catch (error) {
    await Promise.allSettled(work);
    throw tx.error ?? error;
  }
  return { before: { ...before, file: old }, after };
}
