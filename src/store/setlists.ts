import { releaseDoc } from '../pdf';
import { entry } from '../turning';
import { uid, type Setlist } from '../types';
import { moved } from './shared';
import type { Slice } from './state';

export interface SetlistsSlice {
  setlists: Setlist[];
  /** The setlist being played, in its own order, so a piece listed twice comes round again. */
  run: { order: string[]; at: number } | null;

  createSetlist(name: string): void;
  renameSetlist(id: string, name: string): void;
  removeSetlist(id: string): void;
  addToSetlist(id: string, scoreId: string): void;
  removeFromSetlist(id: string, index: number): void;
  moveInSetlist(id: string, from: number, to: number): void;
  openSetlist(id: string): void;
}

export const setlistsSlice: Slice<SetlistsSlice> = (set, get, { keeper }) => {
  const saveSetlist = (id: string, change: (setlist: Setlist) => Setlist) => {
    const current = get().setlists.find((s) => s.id === id);
    if (!current) return;
    const next = change(current);
    set((s) => ({ setlists: s.setlists.map((x) => (x.id === id ? next : x)) }));
    keeper.saveSetlist(id, current, next);
  };

  return {
    setlists: [],
    run: null,

    createSetlist(name) {
      const setlist: Setlist = { id: uid(), name: name.trim() || 'Untitled setlist', scoreIds: [] };
      set((s) => ({ setlists: [...s.setlists, setlist] }));
      keeper.saveSetlist(setlist.id, null, setlist);
    },

    renameSetlist(id, name) {
      if (name.trim()) saveSetlist(id, (s) => ({ ...s, name: name.trim() }));
    },

    removeSetlist(id) {
      const setlist = get().setlists.find((x) => x.id === id);
      if (!setlist) return;
      set((s) => ({ setlists: s.setlists.filter((x) => x.id !== id) }));
      keeper.saveSetlist(id, setlist, null);
    },

    addToSetlist(id, scoreId) {
      saveSetlist(id, (s) => ({ ...s, scoreIds: [...s.scoreIds, scoreId] }));
    },

    removeFromSetlist(id, index) {
      saveSetlist(id, (s) => ({ ...s, scoreIds: s.scoreIds.filter((_, i) => i !== index) }));
    },

    moveInSetlist(id, from, to) {
      saveSetlist(id, (s) => ({ ...s, scoreIds: moved(s.scoreIds, from, to) }));
    },

    openSetlist(id) {
      const { setlists, scores, tabs } = get();
      const setlist = setlists.find((s) => s.id === id);
      if (!setlist) return;
      const order = setlist.scoreIds.filter((scoreId) => scores[scoreId]);
      const next = [...new Set(order)];
      if (!next.length) return get().showToast('This setlist has no scores yet.');
      const before = { tabs, activeId: get().activeId, positions: get().positions };
      tabs.filter((tab) => !next.includes(tab)).forEach(releaseDoc);
      set({ tabs: next, activeId: next[0], panel: null, annotating: false, pendingLink: null, run: { order, at: 0 } });
      next.forEach((scoreId) => get().setPosition(scoreId, entry(scores[scoreId], 1, get().settings.layout === 'scroll')));
      // A setlist takes the place of the open tabs; offer them back if any were closed.
      if (before.tabs.some((tab) => !next.includes(tab))) {
        get().showToast(`“${setlist.name}” opened in place of your tabs.`, {
          label: 'Undo',
          run: () => {
            const tabsNow = before.tabs.filter((tab) => get().scores[tab]);
            set({ run: null, tabs: tabsNow, activeId: before.activeId && tabsNow.includes(before.activeId) ? before.activeId : (tabsNow[0] ?? null) });
            tabsNow.forEach((scoreId) => before.positions[scoreId] && get().setPosition(scoreId, before.positions[scoreId]));
          },
        });
      }
    },
  };
};
