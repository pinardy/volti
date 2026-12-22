import { carriesOn } from '../carry';
import { scrollBus } from '../gestures';
import { moment } from '../hints';
import { firstPlayed, OFFER_MS, pageKey, pastEnd, scoreBeyond, turned, type PastEnd } from '../turning';
import { layersOf, type PagePoint, type Position } from '../types';
import type { Get, Set, Slice } from './state';

/** Tells whether the last bars of a page are carried over to the next, for a score's pages whose markings are loaded (those on screen and next to them). */
export const carriedIn = (get: Get, scoreId: string) => (page: number) => {
  const { scores, items } = get();
  const hidden = new Set(layersOf(scores[scoreId] ?? {}).filter((l) => !l.visible).map((l) => l.id));
  return carriesOn(items[pageKey(scoreId, page)], hidden).length > 0;
};

/** Take back the offer to carry on into the next score, and its message with it if that is still up. */
export function withdrawOffer(set: Set, get: Get) {
  const { offered, toast } = get();
  if (offered) set({ offered: null, toast: toast?.at === offered.at ? null : toast });
}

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
  /** A turn past the end of the score that was answered with the name of the next one: another the same way goes there. For this visit only, and only while that page is up. */
  offered: PastEnd | null;
  /** Carry on into the neighbouring tab (at the end or start of a score). The first turn there only says what comes next, the second goes. */
  continueTab(dir: 1 | -1): void;
  setSpread(spread: boolean): void;
  /** Go to a page and point out a spot on it. */
  showSpot(scoreId: string, spot: PagePoint & { box?: { w: number; h: number } }): void;
}

export const readingSlice: Slice<ReadingSlice> = (set, get, { saveScore }) => ({
  positions: {},
  spread: false,
  flash: null,
  offered: null,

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
    // Turning the other way is no answer to an offer to carry on, even where it leaves the page as it is (in the scrolling layout, or a score of one page).
    if (get().offered?.dir === -dir) withdrawOffer(set, get);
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
    const { activeId, scores, settings } = get();
    if (!activeId || !settings.continueTabs) return;
    const next = scoreBeyond(activeId, dir, get().tabs, get().run);
    if (!next) return;
    const name = next.again ? `${scores[next.id].name} (again)` : scores[next.id].name;
    const turn: PastEnd = { from: activeId, to: next.id, dir, at: Date.now() };
    const answer = pastEnd(get().offered, turn);
    if (answer === 'ignore') return;
    if (answer === 'say') {
      // Someone who taps twice, unsure that the first tap was felt, would land in another piece. So the first turn only says what the second will do.
      const here = scores[activeId].name;
      const text = dir === 1 ? `End of ${here}. Turn again for ${name}.` : `Start of ${here}. Turn back again for ${name}.`;
      set({ offered: turn, toast: { text, at: turn.at, ms: OFFER_MS } });
      return;
    }
    set({ offered: null });
    const { run } = get();
    if (run && next.runAt !== undefined) set({ run: { ...run, at: next.runAt } });
    get().setPosition(next.id, { page: firstPlayed(scores[next.id], dir), half: false });
    get().setActive(next.id);
    get().showToast(name);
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
