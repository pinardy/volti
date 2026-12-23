import { carriesOn } from '../carry';
import { scrollBus } from '../gestures';
import { moment } from '../hints';
import { MAX_STEPS, orderOf, pdfOrder, stepAt, stepBeside, toKeep } from '../playOrder';
import { edge, entry, OFFER_MS, pageKey, pastEnd, scoreBeyond, turnedIn, type PastEnd } from '../turning';
import { layersOf, type PagePoint, type Position } from '../types';
import { afterJump, type WayBack } from '../wayBack';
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

  /** After a jump: where the reader was, while going back there is on offer. For this visit only. When it is over is in the store's index. */
  wayBack: WayBack | null;

  setPosition(scoreId: string, position: Position): void;
  /** Jump to a page of the score on screen. For a page turn there is `turn`. */
  goTo(page: number): void;
  /** Jump to the very start of the piece (-1) or to its very end, which with a play order is the end of that. */
  goToEdge(dir: 1 | -1): void;
  /** Return to where the reader was before jumping. */
  goBack(): void;
  /** Take the offer to go back away. */
  dropWayBack(): void;
  /** Turn the page. Hides the bars when that setting is on, unless `keepBars` (a turn made from the bars themselves). `held` is a key or pedal kept down, repeating. */
  turn(dir: 1 | -1, keepBars?: boolean, held?: boolean): void;
  /** A turn past the end of the score that was answered with the name of the next one: another the same way goes there. For this visit only, and only while that page is up. */
  offered: PastEnd | null;
  /** Carry on into the neighbouring tab (at the end or start of a score). The first turn there only says what comes next, the second goes. */
  continueTab(dir: 1 | -1, held?: boolean): void;
  setSpread(spread: boolean): void;
  /** Show a score's pages cleaned up (whiter paper, darker notes), or as they are. */
  setCleanUp(scoreId: string, on: boolean): void;
  /** Set the order a score's pages are played in. The order of the PDF takes a play order away. */
  setPlayOrder(scoreId: string, order: readonly number[]): void;
  /** Go to a page and point out a spot on it. */
  showSpot(scoreId: string, spot: PagePoint & { box?: { w: number; h: number } }): void;
}

/** Go somewhere that is not a page turn away, and keep the way back to where the reader was. */
function jump(set: Set, get: Get, scoreId: string, to: Position) {
  const before = get();
  const was = before.positions[scoreId] ?? { page: 1, half: false };
  before.setPosition(scoreId, to);
  const { scores, positions, spread } = get();
  // A score that is not on screen has no reader to bring back. Locked for a performance, a jump link is part of the piece.
  if (before.activeId !== scoreId || before.locked || !scores[scoreId]) return;
  set({ wayBack: afterJump(before.wayBack, scoreId, scores[scoreId].rev ?? 0, was, positions[scoreId], spread) });
}

export const readingSlice: Slice<ReadingSlice> = (set, get, { saveScore }) => ({
  positions: {},
  spread: false,
  flash: null,
  offered: null,
  wayBack: null,

  setPosition(scoreId, position) {
    const score = get().scores[scoreId];
    if (!score) return;
    const page = Math.max(1, Math.min(score.pageCount, Math.round(position.page)));
    const order = orderOf(score);
    let next: Position = { page, half: position.half && page < score.pageCount };
    if (order) {
      // The same page can come more than once. Without a step that says which time, it is the one nearest to where the reader is.
      const was = get().positions[scoreId];
      const from = was && (stepAt(order, was) ?? was.step);
      const step = stepAt(order, { page, step: position.step ?? from });
      // A page the order does not have keeps the step the reader came from, to carry on near there.
      next = { page, half: position.half && step !== null && stepBeside(order, step, 1, score.cutPages) !== null, step: step ?? from };
    }
    set((s) => ({ positions: { ...s.positions, [scoreId]: next } }));
    if (get().selection?.scoreId === scoreId && get().selection?.page !== page && !(get().spread && Math.abs((get().selection?.page ?? 0) - page) <= 1)) set({ selection: null });
    if (score.lastPage !== page) saveScore(scoreId, { lastPage: page }, true);
  },

  goTo(page) {
    const { activeId } = get();
    if (activeId) jump(set, get, activeId, { page, half: false });
  },

  goToEdge(dir) {
    const { activeId, scores, settings } = get();
    if (activeId) jump(set, get, activeId, edge(scores[activeId], dir, settings.layout === 'scroll'));
  },

  goBack() {
    const way = get().wayBack;
    if (!way) return;
    set({ wayBack: null });
    const { settings, spread } = get();
    // Half a page on, as it was, only where pages still turn by halves.
    get().setPosition(way.scoreId, { ...way.from, half: way.from.half && settings.halfTurns && settings.layout === 'pages' && !spread });
  },

  dropWayBack() {
    if (get().wayBack) set({ wayBack: null });
  },

  turn(dir, keepBars, held) {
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
    if (settings.layout === 'scroll') return scrollBus.emit(dir, held);
    const to = turnedIn(scores[activeId], positions[activeId] ?? { page: 1, half: false }, dir, spread, settings.halfTurns, carriedIn(get, activeId));
    if (to) return get().setPosition(activeId, to);

    // At the first or last page, or at either end of the play order: carry on into the neighbouring tab.
    get().continueTab(dir, held);
  },

  continueTab(dir, held) {
    const { activeId, scores, settings } = get();
    // A key or pedal kept down runs to the end of the piece and stops there: it is no answer to the question of what comes next.
    if (!activeId || !settings.continueTabs || held) return;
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
    get().setPosition(next.id, entry(scores[next.id], dir, settings.layout === 'scroll'));
    get().setActive(next.id);
    get().showToast(name);
  },

  setSpread(spread) {
    if (get().spread !== spread) set({ spread });
  },

  setCleanUp(scoreId, on) {
    if (!!get().scores[scoreId]?.cleanUp !== on) saveScore(scoreId, { cleanUp: on });
  },

  setPlayOrder(scoreId, order) {
    const score = get().scores[scoreId];
    if (!score) return;
    const pages = order.filter((page) => Number.isInteger(page) && page >= 1 && page <= score.pageCount).slice(0, MAX_STEPS);
    const now = orderOf(score) ?? pdfOrder(score.pageCount);
    if (pages.length && pages.join() !== now.join()) saveScore(scoreId, { playOrder: toKeep(pages, score.pageCount) });
  },

  showSpot(scoreId, spot) {
    jump(set, get, scoreId, { page: spot.page, half: false });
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
