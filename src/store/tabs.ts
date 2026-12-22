import { releaseDoc } from '../pdf';
import { moved } from './shared';
import type { Slice } from './state';

export interface TabsSlice {
  tabs: string[];
  activeId: string | null;

  openScore(id: string): void;
  closeTab(id: string): void;
  setActive(id: string): void;
  stepTab(dir: 1 | -1): void;
  moveTab(from: number, to: number): void;
}

export const tabsSlice: Slice<TabsSlice> = (set, get, { saveScore }) => ({
  tabs: [],
  activeId: null,

  openScore(id) {
    if (!get().scores[id]) return;
    set((s) => ({ tabs: s.tabs.includes(id) ? s.tabs : [...s.tabs, id], activeId: id, panel: null, selection: null }));
    saveScore(id, { openedAt: Date.now() }, true);
  },

  closeTab(id) {
    const { tabs, activeId } = get();
    const index = tabs.indexOf(id);
    if (index < 0) return;
    const next = tabs.filter((t) => t !== id);
    releaseDoc(id);
    set({
      tabs: next,
      activeId: activeId === id ? (next[index] ?? next[index - 1] ?? null) : activeId,
      annotating: next.length ? get().annotating : false,
      pendingLink: null,
    });
  },

  setActive(id) {
    if (!get().tabs.includes(id)) return;
    set({ activeId: id, selection: null, pendingLink: get().pendingLink?.scoreId === id ? get().pendingLink : null });
    if (Date.now() - (get().scores[id]?.openedAt ?? 0) > 60_000) saveScore(id, { openedAt: Date.now() }, true);
  },

  stepTab(dir) {
    const { tabs, activeId } = get();
    if (!activeId || tabs.length < 2) return;
    const next = tabs[(tabs.indexOf(activeId) + dir + tabs.length) % tabs.length];
    get().setActive(next);
  },

  moveTab(from, to) {
    set((s) => ({ tabs: moved(s.tabs, from, to) }));
  },
});
