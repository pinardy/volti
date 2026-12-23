import { forgetCover } from '../covers';
import * as db from '../db';
import type { Hint } from '../hints';
import { loadDoc } from '../pdf';
import { recallSession } from '../session';
import type { CustomStamp, Position, Score, Settings } from '../types';
import type { PenSetup } from './pen';
import { DEFAULT_SETTINGS, pendingDeletes, without, withoutPages } from './shared';
import type { Slice } from './state';

/** How long a deleted score, or a PDF that was replaced, can be brought back. */
export const UNDO_MS = 7000;

export interface LibrarySlice {
  ready: boolean;
  scores: Record<string, Score>;
  /** Every folder by name, including empty ones. A score is in a folder when the name is among its tags. */
  folders: string[];
  /** When the library was last saved to a backup file on this device. */
  lastBackupAt: number | null;
  /** The backup reminder stays quiet until this time. */
  backupSnoozedUntil: number;

  init(): Promise<void>;
  renameScore(id: string, name: string): void;
  updateScore(id: string, patch: Partial<Pick<Score, 'name' | 'composer' | 'tags' | 'crop' | 'pageCrops' | 'scrollSpeed' | 'markScale' | 'tempo' | 'beats' | 'subdivision'>>): void;
  /** Delete a score. It can be brought back from the toast for a few seconds. */
  removeScore(id: string): Promise<void>;
  /** Drop everything cached for a score whose pages were just edited. */
  pagesEdited(scoreId: string): Promise<void>;
  /** Whether something marked on a score, or changed about it, is still on its way to storage. */
  isSaving(scoreId: string): boolean;
  /** Re-read scores and setlists from storage (after a restore). */
  reloadLibrary(): Promise<void>;
  createFolder(name: string): void;
  /** Rename a folder on every score in it. Renaming onto another folder's name puts the two together. */
  renameFolder(from: string, to: string): void;
  /** Delete a folder. Its scores stay in the library. */
  deleteFolder(name: string): void;
  markBackedUp(): void;
  snoozeBackup(): void;
}

export const librarySlice: Slice<LibrarySlice> = (set, get, { keeper, saveScore, saveFolders, syncFolders }) => ({
  ready: false,
  scores: {},
  folders: [],
  lastBackupAt: null,
  backupSnoozedUntil: 0,

  async init() {
    await keeper.recover();
    const [scoreList, setlists, session, settings, customStamps, lastBackupAt, backupSnoozedUntil, gestureHintSeen] = await Promise.all([
      db.getScores(),
      db.getSetlists(),
      recallSession(),
      db.getValue<Partial<Settings>>('settings'),
      db.getValue<CustomStamp[]>('customStamps'),
      db.getValue<number>('lastBackupAt'),
      db.getValue<number>('backupSnoozedUntil'),
      db.getValue<boolean>('gestureHintSeen'),
    ]);
    const [pen, folders, hintsSeen] = await Promise.all([db.getValue<Partial<PenSetup>>('pen'), db.getValue<string[]>('folders'), db.getValue<Hint[]>('hintsSeen')]);
    const scores = Object.fromEntries(scoreList.map((s) => [s.id, s]));
    const tabs = (session?.tabs ?? []).filter((id) => scores[id]);
    const activeId = session?.activeId && tabs.includes(session.activeId) ? session.activeId : (tabs[0] ?? null);
    // Start opening the score on the stand now, while the screen is being put together, rather than after.
    if (activeId) void loadDoc(activeId).catch(() => {});
    const positions = Object.fromEntries(
      scoreList.map((s): [string, Position] => {
        const page = Math.min(session?.pages?.[s.id] ?? (s.lastPage || 1), s.pageCount);
        // Which time through the page it was, for a score with a play order. One that no longer fits is put right at the next turn.
        const step = session?.steps?.[s.id];
        return [s.id, typeof step === 'number' && Number.isInteger(step) ? { page, half: false, step } : { page, half: false }];
      }),
    );
    set({ ready: true, scores, setlists, tabs, activeId, positions, settings: { ...DEFAULT_SETTINGS, ...settings }, customStamps: customStamps ?? [] });
    set({ lastBackupAt: lastBackupAt ?? null, backupSnoozedUntil: backupSnoozedUntil ?? 0, gestureHintSeen: !!gestureHintSeen, hintsSeen: hintsSeen ?? [] });
    // The pen as it was left: tool, colours and each tool's size.
    if (pen) get().applyPen(pen);
    set({ folders: folders ?? [] });
    syncFolders();
    keeper.start();
  },

  renameScore(id, name) {
    if (name.trim()) saveScore(id, { name: name.trim() });
  },

  updateScore(id, patch) {
    const clean = { ...patch };
    if (clean.name !== undefined) {
      clean.name = clean.name.trim();
      if (!clean.name) delete clean.name;
    }
    if (clean.composer !== undefined) clean.composer = clean.composer.trim();
    if (clean.tags) clean.tags = [...new Set(clean.tags.map((t) => t.trim()).filter(Boolean))];
    if (clean.tags) saveFolders([...get().folders, ...clean.tags]);
    saveScore(id, clean);
  },

  async removeScore(id) {
    const score = get().scores[id];
    if (!score) return;
    const tabIndex = get().tabs.indexOf(id);
    const wasActive = get().activeId === id;
    const before = get()
      .setlists.filter((s) => s.scoreIds.includes(id))
      .map((s) => ({ id: s.id, scoreIds: s.scoreIds }));
    const rest = (ids: string[]) => ids.filter((x) => x !== id);

    // Gone from the screen at once; storage is only touched when the undo time is up.
    get().closeTab(id);
    set((s) => {
      const scores = { ...s.scores };
      delete scores[id];
      return { scores, setlists: s.setlists.map((x) => (x.scoreIds.includes(id) ? { ...x, scoreIds: rest(x.scoreIds) } : x)) };
    });

    const commit = () => {
      cancel();
      forgetCover(id);
      for (const b of before) {
        const current = get().setlists.find((x) => x.id === b.id);
        // Storage still has the score in its setlists, as other windows do.
        if (current) keeper.saveSetlist(b.id, { ...current, scoreIds: [...current.scoreIds, ...b.scoreIds.filter((x) => x === id)] }, current);
      }
      keeper.deleteScore(id);
      set((s) => withoutPages(s, id));
    };
    const timer = window.setTimeout(commit, UNDO_MS);
    const cancel = () => {
      window.clearTimeout(timer);
      pendingDeletes.delete(id);
    };
    pendingDeletes.set(id, { commit, cancel });

    get().showToast(`Deleted “${score.name}”.`, {
      label: 'Undo',
      run: () => {
        if (!pendingDeletes.has(id)) return;
        cancel();
        set((s) => ({
          scores: { ...s.scores, [id]: score },
          setlists: s.setlists.map((x) => {
            const b = before.find((y) => y.id === x.id);
            if (!b) return x;
            // Back in its old places, unless the setlist was rearranged in the meantime.
            const untouched = x.scoreIds.join() === rest(b.scoreIds).join();
            return { ...x, scoreIds: untouched ? b.scoreIds : [...x.scoreIds, id] };
          }),
          tabs: tabIndex >= 0 && !s.tabs.includes(id) ? [...s.tabs.slice(0, tabIndex), id, ...s.tabs.slice(tabIndex)] : s.tabs,
          activeId: tabIndex >= 0 && (wasActive || !s.activeId) ? id : s.activeId,
        }));
        // Nothing was stored, but another window may have changed them meanwhile.
        keeper.refresh(`score:${id}`);
        for (const b of before) keeper.refresh(`setlist:${b.id}`);
      },
    });
  },

  async pagesEdited(scoreId) {
    // The score's new revision shows its old pages, markings and undo steps are out of date.
    await get().reloadLibrary();
    set((s) => ({ history: without(s.history, scoreId), selection: null }));
  },

  isSaving: (scoreId) => keeper.isSaving(scoreId),

  async reloadLibrary() {
    await keeper.refreshAll();
    syncFolders();
    keeper.tell();
  },

  createFolder(name) {
    if (name.trim()) saveFolders([...get().folders, name.trim()]);
  },

  renameFolder(from, to) {
    const next = to.trim();
    if (!next || next === from) return;
    saveFolders(get().folders.map((f) => (f === from ? next : f)));
    for (const score of Object.values(get().scores)) {
      if (score.tags?.includes(from)) get().updateScore(score.id, { tags: score.tags.map((t) => (t === from ? next : t)) });
    }
  },

  deleteFolder(name) {
    for (const score of Object.values(get().scores)) {
      if (score.tags?.includes(name)) get().updateScore(score.id, { tags: score.tags.filter((t) => t !== name) });
    }
    saveFolders(get().folders.filter((f) => f !== name));
  },

  markBackedUp() {
    const lastBackupAt = Date.now();
    set({ lastBackupAt });
    keeper.saveOwn('lastBackupAt', null, lastBackupAt);
  },

  snoozeBackup() {
    const backupSnoozedUntil = Date.now() + 14 * 24 * 60 * 60 * 1000;
    set({ backupSnoozedUntil });
    keeper.saveOwn('backupSnoozedUntil', null, backupSnoozedUntil);
  },
});
