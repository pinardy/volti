import * as db from './db';
import { applyChanges, rebase, reuse, type Change } from './merge';
import { createSaver } from './saving';
import type { CustomStamp, Item, Score, Setlist } from './types';
import { createNotebook, findUnsaved, forget as forgetUnsaved } from './unsaved';

/**
 * Keeps what is on screen, what is stored, and what other windows show in step.
 *
 * - A change is shown at once by the store, then handed over here to be stored (see saving.ts for how it waits and is tried again).
 * - It is put onto what is stored at that moment (see merge.ts), so nothing another window saved is lost.
 * - Once stored, the other windows are told what changed. They read it again; they never save because of it, so nothing goes round in circles.
 *
 * What a window is looking at (its tabs, its page, its tool) is its own and is not shared.
 */

/** The part of the store that shows what is stored. */
export interface Shown {
  scores: Record<string, Score>;
  setlists: Setlist[];
  folders: string[];
  customStamps: CustomStamp[];
  /** By `scoreId:page`, for the pages looked at so far. */
  items: Record<string, Item[]>;
  positions: Record<string, { page: number; half: boolean }>;
}

export interface KeeperHost {
  get(): Shown;
  set(patch: (shown: Shown) => Partial<Shown>): void;
  /** Deleted here, while it can still be brought back: storage has it, the screen does not. */
  isLeaving(scoreId: string): boolean;
  /** Another window deleted this score. */
  scoreGone(scoreId: string): void;
  /** A score is about to be replaced by what another window made of it. */
  scoreChanging(before: Score, after: Score): void;
  warn(text: string): void;
  say(text: string): void;
}

/** What windows tell each other: a thing that changed, a score that was deleted, or that anything may have changed. */
type Message = { key: string } | { gone: string } | { all: true };

type Key = `page:${string}:${number}` | `score:${string}` | `setlist:${string}` | `value:${string}`;

const NOT_SAVED = 'Your latest changes are not saved yet. Keep Volti open while it tries again.';
const FULL = 'This device is full, so your latest changes are not saved. Keep Volti open and delete scores or other files to make room.';
const SAVED = 'Everything is saved again.';
const UNREADABLE = 'The markings on this page could not be read. They are still stored. Close Volti and open it again.';
/** How long to wait before reading again when it fails. After the last one the person is told. */
const READ_AGAIN_MS = [300, 1000, 4000];

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** The scores and pages of a key: `page:abc:3` is page 3 of score abc. */
const pageOf = (key: string) => {
  const at = key.lastIndexOf(':');
  return { scoreId: key.slice(5, at), page: Number(key.slice(at + 1)), itemsKey: key.slice(5) };
};
const nameOf = (key: string) => key.slice(key.indexOf(':') + 1);
const isPage = (key: string) => key.startsWith('page:');
const changeItems = (stored: Item[], changes: readonly Change[]) => changes.reduce((now, c) => rebase(now, c.before as Item[], c.after as Item[]), stored);

export function createKeeper(host: KeeperHost) {
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('volti-library');
  const post = (message: Message) => channel?.postMessage(message);

  /** Pages drawn on before their stored markings were read: what is on screen is not all there is. */
  const partial = new Set<string>();
  const loading = new Map<string, Promise<void>>();

  // Reading takes a moment, in which the thing may change. Something read before its latest change is not shown, but read again.
  let clock = 0;
  let allChangedAt = 0;
  const changedAt = new Map<string, number>();
  const touch = (key: string) => changedAt.set(key, ++clock);
  const isStale = (key: string, readAt: number) => Math.max(changedAt.get(key) ?? 0, allChangedAt) > readAt;

  /** Put what is stored on screen, with the changes that are still waiting on top. */
  const show = (key: string, stored: unknown) => {
    const waiting = saver.waiting(key);
    const name = nameOf(key);
    if (isPage(key)) {
      const { itemsKey } = pageOf(key);
      const old = host.get().items[itemsKey];
      const next = changeItems((stored as Item[] | undefined) ?? [], waiting);
      const items = old ? reuse(old, next) : next;
      partial.delete(itemsKey);
      if (items !== old) host.set((s) => ({ items: { ...s.items, [itemsKey]: items } }));
    } else if (key.startsWith('score:')) {
      if (host.isLeaving(name)) return;
      const next = applyChanges(stored, waiting) as Score | null;
      const old = host.get().scores[name];
      if (!next) {
        if (old) host.scoreGone(name);
        return;
      }
      const score = old ? reuse(old, next) : next;
      if (score === old) return;
      if (old) host.scoreChanging(old, score);
      host.set((s) => ({ scores: { ...s.scores, [name]: score }, positions: s.positions[name] ? s.positions : { ...s.positions, [name]: { page: score.lastPage || 1, half: false } } }));
    } else if (key.startsWith('setlist:')) {
      const next = applyChanges(stored, waiting) as Setlist | null;
      const old = host.get().setlists.find((s) => s.id === name);
      if (!next) {
        if (old) host.set((s) => ({ setlists: s.setlists.filter((x) => x.id !== name) }));
        return;
      }
      const shown = { ...next, scoreIds: next.scoreIds.filter((id) => !host.isLeaving(id)) };
      const setlist = old ? reuse(old, shown) : shown;
      if (setlist !== old) host.set((s) => ({ setlists: old ? s.setlists.map((x) => (x.id === name ? setlist : x)) : [...s.setlists, setlist] }));
    } else if (name === 'folders' || name === 'customStamps') {
      const old = host.get()[name];
      const next = reuse<unknown>(old, applyChanges(stored ?? [], waiting));
      if (next !== old) host.set(() => ({ [name]: next }));
    }
  };

  const read = (key: string): Promise<unknown> => {
    if (isPage(key)) {
      const { scoreId, page } = pageOf(key);
      return db.getItems(scoreId, page);
    }
    if (key.startsWith('score:')) return db.getScore(nameOf(key));
    if (key.startsWith('setlist:')) return db.getSetlist(nameOf(key));
    return db.getValue(nameOf(key));
  };

  /** Read one thing and show it. Tells whether that worked. */
  const refresh = async (key: string): Promise<boolean> => {
    for (let failures = 0; ; ) {
      const at = ++clock;
      try {
        const stored = await read(key);
        if (isStale(key, at)) continue;
        show(key, stored);
        return true;
      } catch {
        db.reconnect();
        if (failures === READ_AGAIN_MS.length) return false;
        await pause(READ_AGAIN_MS[failures++]);
      }
    }
  };

  const isShown = (key: string) => !isPage(key) || pageOf(key).itemsKey in host.get().items;

  /** Read everything on screen again. */
  const refreshAll = async () => {
    // Also for what is being read right now.
    const at = (allChangedAt = ++clock);
    const again: Promise<unknown>[] = [];
    const showRead = (key: Key, stored: unknown) => {
      if (isStale(key, at)) again.push(refresh(key));
      else show(key, stored);
    };
    const [scores, setlists, folders, customStamps] = await Promise.all([db.getScores(), db.getSetlists(), db.getValue('folders'), db.getValue('customStamps')]);
    for (const score of scores) showRead(`score:${score.id}`, score);
    for (const setlist of setlists) showRead(`setlist:${setlist.id}`, setlist);
    showRead('value:folders', folders);
    showRead('value:customStamps', customStamps);
    // Not in the list: deleted, or added in the moment since. Looked up one by one to know which.
    const known = new Set([...scores, ...setlists].map((x) => x.id));
    for (const id of Object.keys(host.get().scores)) if (!known.has(id)) again.push(refresh(`score:${id}`));
    for (const { id } of host.get().setlists) if (!known.has(id)) again.push(refresh(`setlist:${id}`));

    const pages = Object.keys(host.get().items).map((itemsKey) => pageOf(`page:${itemsKey}`));
    for (const scoreId of new Set(pages.map((p) => p.scoreId))) {
      const records = new Map((await db.getAllItems(scoreId)).map((r) => [r.page, r.items]));
      for (const { scoreId: id, page, itemsKey } of pages) if (id === scoreId && itemsKey in host.get().items) showRead(`page:${id}:${page}`, records.get(page));
    }
    await Promise.all(again);
  };

  /** What is stored and when, so that news from another window in the meantime is not covered by it. */
  type Written = { stored: unknown; at: number };

  const saver = createSaver({
    async write(key, changes): Promise<Written> {
      const at = ++clock;
      const name = nameOf(key);
      try {
        if (isPage(key)) {
          const { scoreId, page } = pageOf(key);
          return { at, stored: await db.updateItems(scoreId, page, (stored) => changeItems(stored, changes)) };
        }
        if (key.startsWith('value:')) return { at, stored: await db.update('kv', name, (stored) => applyChanges(stored ?? changes[0].before, changes)) };
        if (key.startsWith('setlist:')) return { at, stored: await db.update('setlists', name, (stored) => applyChanges(stored, changes) ?? undefined) };
        // Its file and markings go with it.
        if (changes[changes.length - 1].after === null) return { at, stored: await db.deleteScore(name) };
        return { at, stored: await db.update('scores', name, (stored) => applyChanges(stored, changes) ?? undefined) };
      } catch (error) {
        if (!isFull(error)) db.reconnect();
        throw error;
      }
    },
    saved(key, written, changes) {
      const { stored, at } = written as Written;
      const stale = isStale(key, at);
      touch(key);
      if (isPage(key) && stored === null) void refresh(`score:${pageOf(key).scoreId}`);
      else if (isShown(key) && stale) void refresh(key);
      else if (isShown(key)) show(key, stored);
      if (changes.some((c) => !c.quiet)) post({ key });
      if (!notebook.isEmpty()) writeDown();
    },
    trouble: (error) => host.warn(isFull(error) ? FULL : NOT_SAVED),
    recovered: () => host.say(SAVED),
  });

  const notebook = createNotebook();
  /** Deleting is left out: what is still there after all does no harm, but what is deleted twice might have been brought back in between. */
  const writeDown = () => notebook.write(saver.unsaved().filter(([, changes]) => !changes.some((c) => c.after === null)));
  // Closing, or put away: a tablet may end the app after that without another word.
  const onLeave = () => (document.visibilityState === 'hidden' || !notebook.isEmpty()) && writeDown();
  if (typeof document !== 'undefined') {
    window.addEventListener('pagehide', writeDown);
    document.addEventListener('visibilitychange', onLeave);
  }

  /** Put what earlier windows could not store where it belongs. It may have been stored after all, and changed since: then it stays as it is. */
  const recover = async () => {
    for (const { at, key, changes } of findUnsaved()) {
      try {
        if (isPage(key)) {
          const { scoreId, page } = pageOf(key);
          await db.updateItems(scoreId, page, (stored) => changes.reduce((now, c) => rebase(now, c.before as Item[], c.after as Item[], true), stored));
        } else if (key.startsWith('value:')) await db.update('kv', nameOf(key), (stored) => applyChanges(stored ?? changes[0].before, changes));
        // A setlist that was made then, and is there, is not made again.
        else if (key.startsWith('setlist:')) await db.update('setlists', nameOf(key), (stored) => applyChanges(stored, stored ? changes.filter((c) => c.before !== null) : changes) ?? undefined);
        else await db.update('scores', nameOf(key), (stored) => applyChanges(stored, changes) ?? undefined);
        post({ key });
      } catch {
        // Still no room. It joins what is waiting, so the person hears of it, and is written down again.
        for (const change of changes) saver.save(key, change);
        writeDown();
      }
      forgetUnsaved(at);
    }
  };

  const forget = (scoreId: string) => saver.drop((key) => key === `score:${scoreId}` || (isPage(key) && pageOf(key).scoreId === scoreId));

  /** Until the library has been read there is nothing to keep up to date, only something to catch up with. */
  let started = false;
  let missed = false;
  const hear = (message: Message) => {
    if (!started) missed = true;
    else if ('all' in message) void refreshAll().catch(() => {});
    else if ('gone' in message) {
      touch(`score:${message.gone}`);
      forget(message.gone);
      host.scoreGone(message.gone);
    } else if ('key' in message) {
      touch(message.key);
      if (isShown(message.key)) void refresh(message.key);
    }
  };
  channel?.addEventListener('message', (e: MessageEvent<Message>) => hear(e.data));
  // Messages do not always reach a window that is put away, so it looks again when it comes back.
  const onVisible = () => document.visibilityState === 'visible' && hear({ all: true });
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);

  const isLoaded = (scoreId: string, page: number) => `${scoreId}:${page}` in host.get().items && !partial.has(`${scoreId}:${page}`);
  let readWarned = false;
  /** Read a page's stored markings, unless they are on screen already. */
  const loadPage = (scoreId: string, page: number): Promise<void> => {
    const itemsKey = `${scoreId}:${page}`;
    if (isLoaded(scoreId, page)) return Promise.resolve();
    let load = loading.get(itemsKey);
    if (!load) {
      load = refresh(`page:${itemsKey}`).then((ok) => {
        loading.delete(itemsKey);
        if (!ok && !readWarned) host.warn(UNREADABLE);
        readWarned = !ok;
      });
      loading.set(itemsKey, load);
    }
    return load;
  };

  return {
    /** Before anything is read: what was not stored the last time. */
    recover,
    /** The library has been read and is on screen. */
    start() {
      started = true;
      if (missed) hear({ all: true });
    },
    loadPage,
    isLoaded,
    /** The page is about to be marked before its stored markings have been read. */
    startPage(scoreId: string, page: number) {
      const itemsKey = `${scoreId}:${page}`;
      if (itemsKey in host.get().items) return;
      partial.add(itemsKey);
      host.set((s) => ({ items: { ...s.items, [itemsKey]: [] } }));
      void loadPage(scoreId, page);
    },
    savePage: (scoreId: string, page: number, before: Item[], after: Item[]) => saver.save(`page:${scoreId}:${page}`, { before, after }),
    /** `quiet` for what is only about where this window is, such as the page it is at. */
    saveScore: (before: Score, after: Score, quiet = false) => saver.save(`score:${before.id}`, { before, after, quiet }),
    /** Delete a score for good, with its file and markings. The other windows close it. */
    deleteScore(scoreId: string) {
      forget(scoreId);
      saver.save(`score:${scoreId}`, { before: null, after: null });
      // Told now and not once it is done: this may be the last thing before the window closes.
      post({ gone: scoreId });
    },
    /** Null for a setlist that is made (`before`) or deleted (`after`). */
    saveSetlist: (id: string, before: Setlist | null, after: Setlist | null) => saver.save(`setlist:${id}`, { before, after }),
    /** Something of the library that is not a score: its folders or stamps. */
    saveShared: (name: 'folders' | 'customStamps', before: unknown, after: unknown) => saver.save(`value:${name}`, { before, after }),
    /** Something this window remembers for the next visit: settings, the pen, what has been dismissed. */
    saveOwn: (name: string, before: unknown, after: unknown) => saver.save(`value:${name}`, { before, after, quiet: true }),
    /** Whether changes to a score or its pages are still waiting to be stored. */
    isSaving: (scoreId: string) => saver.unsaved().some(([key]) => key === `score:${scoreId}` || (isPage(key) && pageOf(key).scoreId === scoreId)),
    refresh: (key: Key) => void refresh(key),
    refreshAll,
    /** Another window needs to look at something, or without a key at everything. */
    tell: (key?: Key) => post(key ? { key } : { all: true }),
    close() {
      channel?.close();
      if (typeof document === 'undefined') return;
      document.removeEventListener('visibilitychange', onVisible);
      document.removeEventListener('visibilitychange', onLeave);
      window.removeEventListener('pagehide', writeDown);
    },
  };
}

const isFull = (error: unknown) => error instanceof Error && error.name === 'QuotaExceededError';
