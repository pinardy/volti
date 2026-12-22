import 'fake-indexeddb/auto';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as db from '../../src/db';
import { createKeeper, type Shown } from '../../src/sync';
import type { Item, Score, Setlist } from '../../src/types';
import { createNotebook, findUnsaved } from '../../src/unsaved';

const item = (id: string, x = 0): Item => ({ id, type: 'text', x, y: 0, text: id, size: 10, color: '#000' });
const score: Score = { id: 's', name: 'Suite', pageCount: 3, addedAt: 0, bytes: 0, lastPage: 1, bookmarks: [], links: [] };
const setlist = (scoreIds: string[]): Setlist => ({ id: 'l', name: 'Friday', scoreIds });
const ids = async () => (await db.getItems('s', 1)).map((i) => `${i.id}${'x' in i && i.x ? i.x : ''}`).join(' ');

/** localStorage, as an object whose keys are its entries, with room for so many characters. */
function fakeStorage(room = 1e6) {
  const methods = {
    getItem: (key: string) => entries[key] ?? null,
    setItem(key: string, value: string) {
      if (value.length > room) throw new DOMException('full', 'QuotaExceededError');
      entries[key] = value;
    },
    removeItem(key: string) {
      delete entries[key];
    },
  };
  const entries = Object.create(methods) as Record<string, string> & typeof methods;
  return entries;
}

const warn = vi.fn();
const start = () => {
  const shown: Shown = { scores: {}, setlists: [], folders: [], customStamps: [], items: {}, positions: {} };
  return createKeeper({ get: () => shown, set: vi.fn(), isLeaving: () => false, scoreGone: vi.fn(), scoreChanging: vi.fn(), warn, say: vi.fn() });
};
let keeper: ReturnType<typeof start>;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  vi.stubGlobal('localStorage', fakeStorage());
  db.reconnect();
  warn.mockClear();
  await db.putScore(score);
  keeper = start();
});
afterEach(() => {
  keeper.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const left = [
  { before: [], after: [item('a')] },
  { before: [item('a')], after: [item('a', 5), item('b')] },
];

it('puts back what was not stored, once', async () => {
  createNotebook().write([['page:s:1', left]]);
  await keeper.recover();
  expect(await ids()).toBe('a5 b');
  expect(findUnsaved()).toEqual([]);
});

it('leaves what was stored after all, and changed since, as it is', async () => {
  await db.putItems('s', 1, [item('a', 9), item('b'), item('c')]);
  createNotebook().write([['page:s:1', left]]);
  await keeper.recover();
  expect(await ids()).toBe('a9 b c');
});

it('does not bring back the markings of a deleted score', async () => {
  await db.deleteScore('s');
  createNotebook().write([['page:s:1', left], ['score:s', [{ before: score, after: { ...score, name: 'Partita' } }]]]);
  await keeper.recover();
  expect(await ids()).toBe('');
  expect(await db.getScores()).toEqual([]);
});

it('makes a new setlist, but not over one that has been changed since', async () => {
  createNotebook().write([['setlist:l', [{ before: null, after: setlist(['s']) }]]]);
  await keeper.recover();
  expect(await db.getSetlists()).toEqual([setlist(['s'])]);
  createNotebook().write([['setlist:l', [{ before: null, after: setlist([]) }]]]);
  await keeper.recover();
  expect(await db.getSetlists()).toEqual([setlist(['s'])]);
});

it('keeps trying when there is still no room, and says so', async () => {
  createNotebook().write([['page:s:1', left]]);
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  await keeper.recover();
  // Written down again, in case this window closes too.
  expect(findUnsaved().map((u) => u.key)).toEqual(['page:s:1']);
  await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('full')));
  put.mockRestore();
  await vi.waitFor(async () => expect(await ids()).toBe('a5 b'), 4000);
  await vi.waitFor(() => expect(findUnsaved()).toEqual([]));
});

it('writes down what fits, and forgets what has been stored', () => {
  vi.stubGlobal('localStorage', fakeStorage(400));
  const notebook = createNotebook();
  const small = [{ before: [], after: [item('a')] }];
  notebook.write([['page:s:1', [{ before: [], after: Array.from({ length: 20 }, (_, i) => item(`x${i}`)) }]], ['page:s:2', small]]);
  expect(findUnsaved().map((u) => u.key)).toEqual(['page:s:2']);
  notebook.write([]);
  expect(findUnsaved()).toEqual([]);
  expect(notebook.isEmpty()).toBe(true);
});

it('ignores what cannot be read', () => {
  localStorage.setItem('volti-unsaved:abc:page:s:1', '{');
  localStorage.setItem('something-else', '1');
  expect(findUnsaved()).toEqual([]);
  expect(localStorage.getItem('volti-unsaved:abc:page:s:1')).toBeNull();
});
