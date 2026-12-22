import { carriesOn } from '../carry';
import { scrollBus } from '../gestures';
import { moment } from '../hints';
import { firstPlayed, pageKey, turned } from '../turning';
import { layersOf, type PagePoint, type Position } from '../types';
import type { Get, Slice } from './state';

/** Tells whether the last bars of a page are carried over to the next, for a score's pages whose markings are loaded (those on screen and next to them). */
export const carriedIn = (get: Get, scoreId: string) => (page: number) => {
  const { scores, items } = get();
  const hidden = new Set(layersOf(scores[scoreId] ?? {}).filter((l) => !l.visible).map((l) => l.id));
  return carriesOn(items[pageKey(scoreId, page)], hidden).length > 0;
};

export interface ReadingSlice {
  positions: Record<string, Position>;
  /** The viewer is currently showing two pages side by side. */
  spread: boolean;
  /** A spot on the page to point out for a moment: where a jump landed, or the words that were searched for (`box`). */
  flash: (PagePoint & { scoreId: string; at: number; box?: { w: number; h: number } }) | null;

  setPosition(scoreId: string, position: Position): void;
  goTo(page: number): void;
  /** Turn the page. Hides the bars when that setting is on, unless `keepBars` (a turn made from the bars themselves). */
  turn(dir: 1 | -1, keepBars?: boolean): void;
  /** Carry on into the neighbouring tab (at the end or start of a score). */
  continueTab(dir: 1 | -1): void;
  setSpread(spread: boolean): void;
  /** Go to a page and point out a spot on it. */
  showSpot(scoreId: string, spot: PagePoint & { box?: { w: number; h: number } }): void;
}

export const readingSlice: Slice<ReadingSlice> = (set, get, { saveScore }) => ({
  positions: {},
  spread: false,
  flash: null,

  setPosition(scoreId, position) {
    const score = get().scores[scoreId];
    if (!score) return;
    const page = Math.max(1, Math.min(score.pageCount, Math.round(position.page)));
    const half = position.half && page < score.pageCount;
    set((s) => ({ positions: { ...s.positions, [scoreId]: { page, half } } }));
    if (get().selection?.scoreId === scoreId && get().selection?.page !== page && !(get().spread && Math.abs((get().selection?.page ?? 0) - page) <= 1)) set({ selection: null });
    if (score.lastPage !== page) saveScore(scoreId, { lastPage: page }, true);
  },

  goTo(page) {
    const { activeId } = get();
    if (activeId) get().setPosition(activeId, { page, half: false });
  },

  turn(dir, keepBars) {
    const { activeId, scores, positions, spread, settings } = get();
    if (!activeId) return;
    moment('turn');
    // Going back with the bars up is a pause as well, for those who never hide them.
    if (dir < 0 && get().barsVisible) moment('pause');
    // A mark made in passing is finished once the music moves on.
    if (!get().pendingLink) get().endQuickInk();
    if (!keepBars && settings.autoHideBars && get().barsVisible && !get().annotating && !get().pendingLink) set({ barsVisible: false });
    if (settings.layout === 'scroll') return scrollBus.emit(dir);
    const to = turned(positions[activeId] ?? { page: 1, half: false }, dir, scores[activeId].pageCount, spread, settings.halfTurns, scores[activeId].cutPages, carriedIn(get, activeId));
    if (to) return get().setPosition(activeId, to);

    // At the first or last page: carry on into the neighbouring tab.
    get().continueTab(dir);
  },

  continueTab(dir) {
    const { activeId, scores, settings, tabs, run } = get();
    if (!activeId || !settings.continueTabs) return;
    // In a setlist, follow its order (repeats included) rather than the tabs.
    if (run) {
      let at = run.order[run.at] === activeId ? run.at : run.order.indexOf(activeId);
      if (at >= 0) {
        let next = at + dir;
        while (run.order[next] && !tabs.includes(run.order[next])) next += dir;
        const nextId = run.order[next];
        if (!nextId) return;
        at = next;
        set({ run: { ...run, at } });
        get().setPosition(nextId, { page: firstPlayed(scores[nextId], dir), half: false });
        get().setActive(nextId);
        const again = run.order.slice(0, at).includes(nextId);
        get().showToast(again ? `${scores[nextId].name} (again)` : scores[nextId].name);
        return;
      }
    }
    const nextId = tabs[tabs.indexOf(activeId) + dir];
    if (!nextId) return;
    get().setPosition(nextId, { page: firstPlayed(scores[nextId], dir), half: false });
    get().setActive(nextId);
    get().showToast(scores[nextId].name);
  },

  setSpread(spread) {
    if (get().spread !== spread) set({ spread });
  },

  showSpot(scoreId, spot) {
    get().setPosition(scoreId, { page: spot.page, half: false });
    // Bars that lie over the page would cover words found near its top or bottom.
    if (spot.box && get().settings.autoHideBars) set({ barsVisible: false });
    const at = Date.now();
    set({ flash: { ...spot, scoreId, at } });
    // Words take longer to find on the page than a landing place.
    setTimeout(() => {
      if (get().flash?.at === at) set({ flash: null });
    }, spot.box ? 4000 : 2000);
  },
});
