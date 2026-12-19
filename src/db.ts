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
export const putScore = async (score: Score) => void (await (await db()).put('scores', score));
export const getFile = async (id: string) => (await db()).get('files', id);
export const putFile = async (id: string, data: ArrayBuffer) => void (await (await db()).put('files', data, id));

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
export const putSetlist = async (setlist: Setlist) => void (await (await db()).put('setlists', setlist));
export const deleteSetlist = async (id: string) => void (await (await db()).delete('setlists', id));

export const getValue = async <T,>(key: string) => (await (await db()).get('kv', key)) as T | undefined;
export const setValue = async (key: string, value: unknown) => void (await (await db()).put('kv', value, key));
export const deleteValue = async (key: string) => void (await (await db()).delete('kv', key));

/** Replace every page of markings for a score (after its pages were edited). */
export async function replaceAllItems(scoreId: string, records: { page: number; items: Item[] }[]) {
  const database = await db();
  const tx = database.transaction('annotations', 'readwrite');
  const keys = await tx.store.index('byScore').getAllKeys(scoreId);
  await Promise.all(keys.map((key) => tx.store.delete(key)));
  await Promise.all(records.filter((r) => r.items.length).map((r) => tx.store.put({ scoreId, page: r.page, items: r.items })));
  await tx.done;
}
