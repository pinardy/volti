import 'fake-indexeddb/auto';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as db from '../../src/db';
import { createKeeper, type Shown } from '../../src/sync';
import type { Item, Score, Setlist } from '../../src/types';

/** Two windows on one device: each its own memory, sharing the database and the channel. */
function openWindow() {
  let shown: Shown = { scores: {}, setlists: [], folders: [], customStamps: [], items: {}, positions: {} };
  const set = vi.fn((patch: (s: Shown) => Partial<Shown>) => void (shown = { ...shown, ...patch(shown) }));
  const leaving = new Set<string>();
  const host = {
    get: () => shown,
    set,
    isLeaving: (id: string) => leaving.has(id),
    scoreGone: vi.fn((id: string) => set((s) => ({ scores: Object.fromEntries(Object.entries(s.scores).filter(([k]) => k !== id)) }))),
    scoreChanging: vi.fn(),
    warn: vi.fn(),
    say: vi.fn(),
  };
  const keeper = createKeeper(host);
  keeper.start();
  return {
    ...host,
    keeper,
    leaving,
    ids: (page = 1) => shown.items[`s:${page}`]?.map((i) => i.id).join(''),
    /** What the store does when a page is marked. */
    mark(edit: (items: Item[]) => Item[], page = 1) {
      keeper.startPage('s', page);
      const before = shown.items[`s:${page}`];
      const after = edit(before);
      set((s) => ({ items: { ...s.items, [`s:${page}`]: after } }));
      keeper.savePage('s', page, before, after);
    },
    patch(change: Partial<Score>, quiet = false) {
      const before = shown.scores.s;
      const after = { ...before, ...change };
      set((s) => ({ scores: { ...s.scores, s: after } }));
      keeper.saveScore(before, after, quiet);
    },
  };
}

const item = (id: string, x = 0): Item => ({ id, type: 'text', x, y: 0, text: id, size: 10, color: '#000' });
const score: Score = { id: 's', name: 'Suite', pageCount: 3, addedAt: 0, bytes: 0, lastPage: 1, bookmarks: [], links: [] };
const storedIds = async (page = 1) => (await db.getItems('s', page)).map((i) => i.id).join('');
let a: ReturnType<typeof openWindow>;
let b: ReturnType<typeof openWindow>;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  db.reconnect();
  await db.putScore(score);
  await db.putItems('s', 1, [item('o')]);
  [a, b] = [openWindow(), openWindow()];
  await Promise.all([a.keeper.refreshAll(), b.keeper.refreshAll()]);
});
afterEach(() => {
  vi.restoreAllMocks();
  a.keeper.close();
  b.keeper.close();
});

it('keeps both windows’ markings and shows them in both', async () => {
  await Promise.all([a.keeper.loadPage('s', 1), b.keeper.loadPage('s', 1)]);
  // At the same moment, neither knowing of the other's.
  a.mark((now) => [...now, item('a')]);
  b.mark((now) => [...now, item('b')]);
  await vi.waitFor(async () => {
    expect((await db.getItems('s', 1)).map((i) => i.id).sort()).toEqual(['a', 'b', 'o']);
    expect(a.ids()).toBe(await storedIds());
    expect(b.ids()).toBe(await storedIds());
  });
});

it('does not send news round in circles', async () => {
  await Promise.all([a.keeper.loadPage('s', 1), b.keeper.loadPage('s', 1)]);
  const said = vi.spyOn(BroadcastChannel.prototype, 'postMessage');
  a.mark((now) => [...now, item('a')]);
  a.patch({ name: 'Partita' });
  a.patch({ lastPage: 3 }, true);
  await vi.waitFor(() => expect([b.ids(), b.get().scores.s.name]).toEqual(['oa', 'Partita']));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(said).toHaveBeenCalledTimes(2);
});

it('keeps what is stored when a page is marked before it was read', async () => {
  a.mark((now) => [...now, item('a')]);
  expect(a.ids()).toBe('a');
  expect(a.keeper.isLoaded('s', 1)).toBe(false);
  await vi.waitFor(() => expect(a.ids()).toBe('oa'));
  expect(a.keeper.isLoaded('s', 1)).toBe(true);
  await vi.waitFor(async () => expect(await storedIds()).toBe('oa'));
});

it('keeps what is stored when reading it fails, and reads it later', async () => {
  const read = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(() => {
    throw new DOMException('gone', 'UnknownError');
  });
  const loaded = a.keeper.loadPage('s', 1);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(a.ids()).toBeUndefined();
  read.mockRestore();
  a.mark((now) => [...now, item('a')]);
  await loaded;
  expect(a.ids()).toBe('oa');
  expect(await storedIds()).toBe('oa');
  expect(a.warn).not.toHaveBeenCalled();
});

it('shows unsaved markings on top of what comes from storage, and saves them once it can', async () => {
  await Promise.all([a.keeper.loadPage('s', 1), b.keeper.loadPage('s', 1)]);
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  a.mark((now) => [...now, item('a')]);
  a.mark((now) => [...now, item('c')]);
  await vi.waitFor(() => expect(a.warn).toHaveBeenCalledTimes(1));
  expect(a.warn.mock.calls[0]).toEqual([expect.stringContaining('full')]);
  put.mockRestore();
  await db.putItems('s', 1, [item('o'), item('z')]);
  await a.keeper.refreshAll();
  expect(a.ids()).toBe('ozac');
  a.patch({ name: 'Partita' });
  await vi.waitFor(async () => expect(await storedIds()).toBe('ozac'));
  await vi.waitFor(() => expect(a.say).toHaveBeenCalledTimes(1));
  expect(a.warn).toHaveBeenCalledTimes(1);
});

it('tells whether changes to a score are still on their way to storage', async () => {
  await a.keeper.loadPage('s', 2);
  expect(a.keeper.isSaving('s')).toBe(false);
  a.mark((now) => [...now, item('a')], 2);
  expect(a.keeper.isSaving('s')).toBe(true);
  expect(a.keeper.isSaving('other')).toBe(false);
  await vi.waitFor(() => expect(a.keeper.isSaving('s')).toBe(false));
  expect(await storedIds(2)).toBe('a');
  // Where this window is in a score is nobody's loss.
  a.patch({ lastPage: 2 }, true);
  expect(a.keeper.isSaving('s')).toBe(false);
  a.patch({ name: 'Partita' });
  expect(a.keeper.isSaving('s')).toBe(true);
  await vi.waitFor(() => expect(a.keeper.isSaving('s')).toBe(false));
});

it('notices a write that fails only as it is finished', async () => {
  await a.keeper.loadPage('s', 1);
  const put = IDBObjectStore.prototype.put;
  let failing = 2;
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
    const request = put.apply(this, args);
    if (failing-- > 0) queueMicrotask(() => this.transaction.abort());
    return request;
  });
  a.mark((now) => [...now, item('a')]);
  await vi.waitFor(() => expect(a.warn).toHaveBeenCalledTimes(1));
  expect(await storedIds()).toBe('o');
  expect(a.ids()).toBe('oa');
  a.mark((now) => [...now, item('b')]);
  await vi.waitFor(async () => expect(await storedIds()).toBe('oab'));
});

it('puts changes to a score together', async () => {
  a.patch({ bookmarks: [{ id: 'x', page: 1, title: 'A' }] });
  b.patch({ bookmarks: [{ id: 'y', page: 2, title: 'B' }], lastPage: 2 });
  await vi.waitFor(async () => expect(await db.getScore('s')).toMatchObject({ lastPage: 2, bookmarks: [{ id: 'x' }, { id: 'y' }] }));
  await vi.waitFor(() => expect(a.get().scores.s.bookmarks.length).toBe(2));
  expect(a.get().positions.s.page).toBe(1);
});

it('closes a deleted score in the other window, and nothing brings it back', async () => {
  await b.keeper.loadPage('s', 1);
  a.leaving.add('s');
  a.keeper.deleteScore('s');
  await vi.waitFor(() => expect(b.scoreGone).toHaveBeenCalledWith('s'));
  // Still being written when the news came.
  b.keeper.saveScore(score, { ...score, name: 'Back' });
  b.keeper.savePage('s', 1, [], [item('b')]);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(await db.getScores()).toEqual([]);
  expect(await db.getAllItems('s')).toEqual([]);
});

it('keeps setlists in step', async () => {
  const list = (scoreIds: string[]): Setlist => ({ id: 'l', name: 'Friday', scoreIds });
  a.keeper.saveSetlist('l', null, list(['s']));
  await vi.waitFor(() => expect(b.get().setlists).toEqual([list(['s'])]));
  b.keeper.saveSetlist('l', list(['s']), null);
  await vi.waitFor(() => expect(a.get().setlists).toEqual([]));
  // A change made before the news came does not bring it back.
  a.keeper.saveSetlist('l', list(['s']), list(['s', 's']));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(await db.getSetlists()).toEqual([]);
});
