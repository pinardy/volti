import { forgetDoc } from '../pdf';
import { createKeeper, type Shown } from '../sync';
import { layersOf, type Score, type Settings } from '../types';
import type { Get, Set, State } from './state';

export const DEFAULT_SETTINGS: Settings = { twoPages: true, halfTurns: false, continueTabs: true, stylusOnly: true, paper: 'white', layout: 'pages', theme: 'dark', autoHideBars: true, penStarts: true, paletteDock: 'bottom', librarySort: 'name', libraryView: 'covers', tuningA: 440, countIn: false, silentBeat: false };

/** Scores deleted moments ago: each entry finishes the deletion, unless it is undone first. */
export const pendingDeletes = new Map<string, { commit(): void; cancel(): void }>();

/** Finish every deletion that is still waiting for a possible undo. */
export function flushDeletes() {
  [...pendingDeletes.values()].forEach(({ commit }) => commit());
}

export function moved<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export const without = <T,>(record: Record<string, T>, key: string): Record<string, T> => Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
/** Let go of a score's markings and undo steps. */
export const withoutPages = (s: Pick<State, 'items' | 'history'>, scoreId: string) => ({ items: Object.fromEntries(Object.entries(s.items).filter(([k]) => !k.startsWith(`${scoreId}:`))), history: without(s.history, scoreId) });

/** What more than one slice needs: the keeper, and the ways in which scores and folders are changed. */
export function createShared(set: Set, get: Get) {
  const saveScore = (id: string, patch: Partial<Score>, quiet = false) => {
    const score = get().scores[id];
    if (!score) return;
    const next = { ...score, ...patch };
    set((s) => ({ scores: { ...s.scores, [id]: next } }));
    keeper.saveScore(score, next, quiet);
  };

  /** Stores what is changed below, and shows what other windows change. */
  const keeper = createKeeper({
    get,
    set: (patch: (shown: Shown) => Partial<Shown>) => set(patch),
    isLeaving: (id) => pendingDeletes.has(id),
    scoreGone(id) {
      // It cannot be brought back here either: its file is no longer stored.
      pendingDeletes.get(id)?.cancel();
      const score = get().scores[id];
      if (!score) return;
      const wasOpen = get().tabs.includes(id);
      get().closeTab(id);
      set((s) => ({ ...withoutPages(s, id), scores: without(s.scores, id), setlists: s.setlists.map((x) => (x.scoreIds.includes(id) ? { ...x, scoreIds: x.scoreIds.filter((y) => y !== id) } : x)) }));
      if (wasOpen) get().showToast(`“${score.name}” was deleted in another window.`);
    },
    scoreChanging(before, after) {
      const layers = new Set(layersOf(after).map((l) => l.id));
      const { id } = before;
      if ((after.rev ?? 0) !== (before.rev ?? 0)) {
        // Its pages were edited, or replaced from a backup.
        forgetDoc(id);
        set((s) => ({ ...withoutPages(s, id), positions: { ...s.positions, [id]: { page: Math.min(s.positions[id]?.page ?? 1, after.pageCount), half: false } } }));
      } else if (layersOf(before).some((l) => !layers.has(l.id))) {
        // Undo would bring back markings on a layer that no longer exists.
        set((s) => ({ history: without(s.history, id) }));
      }
    },
    warn(text) {
      get().showToast(text, get().locked ? undefined : { label: 'Library', run: () => get().setPanel('library') });
    },
    say: (text) => get().showToast(text),
  });

  /** Keep the folder list: the names given, without repeats, in the order they were made. */
  const saveFolders = (names: string[]) => {
    const next = [...new Set(names)];
    const now = get().folders;
    if (next.length === now.length && next.every((f, i) => f === now[i])) return;
    set({ folders: next });
    keeper.saveShared('folders', now, next);
  };
  /** Every tag on a score is a folder, so ones that arrive with a backup or an older library join the list. */
  const syncFolders = () => saveFolders([...get().folders, ...Object.values(get().scores).flatMap((s) => s.tags ?? [])]);

  return { keeper, saveScore, saveFolders, syncFolders };
}
