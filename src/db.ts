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
  });
  return dbPromise;
}

export const getScores = async () => (await db()).getAll('scores');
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
export const putSetlist = async (setlist: Setlist) => {
  await (await db()).put('setlists', setlist);
};
export const deleteSetlist = async (id: string) => {
  await (await db()).delete('setlists', id);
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
