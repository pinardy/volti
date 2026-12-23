import { orderOf, stepBeside, turnedInOrder } from './playOrder';
import type { Position, Score } from './types';

export const pageKey = (scoreId: string, page: number) => `${scoreId}:${page}`;

/** The next page that is played after (or before) this one, passing over pages that are cut. Null when there is none. */
export function pageBeside(page: number, dir: 1 | -1, count: number, cut: readonly number[] = []): number | null {
  for (let p = page + dir; p >= 1 && p <= count; p += dir) if (!cut.includes(p)) return p;
  return null;
}

/**
 * Where a page turn lands within a score, or null at its first or last page (where the turn
 * carries on into the next tab instead). The viewer uses this too, to draw those pages ahead of the turn.
 * Pages that are cut are passed over. Of two pages side by side, both have to be.
 * A page whose last bars are carried over (`carried`) turns in one go, never by half: the next page shows those bars itself.
 */
export function turned(pos: Position, dir: 1 | -1, count: number, spread: boolean, halfTurns: boolean, cut: readonly number[] = [], carried: (page: number) => boolean = () => false): Position | null {
  const at = (page: number | null, half = false) => (page === null ? null : { page, half });
  if (spread) {
    const left = pos.page - ((pos.page - 1) % 2);
    const beside = pageBeside(dir === 1 ? left + 1 : left, dir, count, cut);
    return beside === null ? null : at(beside - ((beside - 1) % 2));
  }
  const next = pageBeside(pos.page, dir, count, cut);
  if (halfTurns) {
    if (dir === 1) return pos.half || next === null || carried(pos.page) ? at(next) : at(pos.page, true);
    return pos.half ? at(pos.page) : at(next, next === null || !carried(next));
  }
  return at(next);
}

/** What of a score tells where a turn lands. */
type Turned = Pick<Score, 'pageCount' | 'cutPages' | 'playOrder'>;

/** Where a page turn lands in a score, by its play order if it has one (see playOrder.ts) and by the order of the PDF if not. */
export function turnedIn(score: Turned, pos: Position, dir: 1 | -1, spread: boolean, halfTurns: boolean, carried?: (page: number) => boolean): Position | null {
  const order = orderOf(score);
  if (order) return turnedInOrder(order, pos, dir, spread, halfTurns, score.cutPages, carried);
  return turned(pos, dir, score.pageCount, spread, halfTurns, score.cutPages, carried);
}

/** Where a score is entered: its first page that is played, or coming from behind its last. */
export const firstPlayed = (score: Score, dir: 1 | -1) => (dir === 1 ? pageBeside(0, 1, score.pageCount, score.cutPages) : pageBeside(score.pageCount + 1, -1, score.pageCount, score.cutPages)) ?? 1;

/** The same as a place to be at. With a play order it is the first step that is played, or the last. Not where the pages scroll (`scrolling`): there they stay in the order of the PDF. */
export function entry(score: Score, dir: 1 | -1, scrolling = false): Position {
  const order = scrolling ? null : orderOf(score);
  const step = order && stepBeside(order, dir === 1 ? -1 : order.length, dir, score.cutPages);
  if (!order || step === null) return { page: firstPlayed(score, dir), half: false };
  return { page: order[step], half: false, step };
}

/** The very start of a piece and its very end, for the Home and End keys. */
export function edge(score: Score, dir: 1 | -1, scrolling = false): Position {
  const order = scrolling ? null : orderOf(score);
  if (!order) return { page: dir === 1 ? score.pageCount : 1, half: false };
  const step = dir === 1 ? order.length - 1 : 0;
  return { page: order[step], half: false, step };
}

/**
 * The score that a turn past the end of this one leads to, or null when there is none that way.
 * In a setlist that is being played (`run`) it is the next in its order, repeats included, rather than the next tab;
 * `runAt` is then its place in that order, and `again` tells that the setlist has had the score before.
 */
export function scoreBeyond(scoreId: string, dir: 1 | -1, tabs: readonly string[], run: { order: readonly string[]; at: number } | null): { id: string; runAt?: number; again: boolean } | null {
  if (run) {
    const at = run.order[run.at] === scoreId ? run.at : run.order.indexOf(scoreId);
    if (at >= 0) {
      let next = at + dir;
      // A score of the setlist whose tab was closed is passed over.
      while (run.order[next] && !tabs.includes(run.order[next])) next += dir;
      const id = run.order[next];
      return id ? { id, runAt: next, again: run.order.slice(0, next).includes(id) } : null;
    }
  }
  const id = tabs[tabs.indexOf(scoreId) + dir];
  return id ? { id, again: false } : null;
}

/** A turn past the first or last page of the score `from`, made at the time `at`, which would carry on into the score `to`. */
export interface PastEnd {
  from: string;
  to: string;
  dir: 1 | -1;
  at: number;
}

/** A second turn this soon after the first is the same tap landing twice, not an answer to what the first one said. */
export const STRAY_MS = 600;
/** How long the offer to carry on stands, and its message with it. After that a turn past the end is a first one again. */
export const OFFER_MS = 8000;

/**
 * What a turn past the end of a score does, given the one before it that was answered with the name of the next score (`offered`).
 * The first is only told what comes next ('say'), so that a tap too many at the end of a piece does not change piece.
 * Another the same way moves on ('go'), unless it follows so closely that it must be the same stray tap ('ignore').
 */
export function pastEnd(offered: PastEnd | null, turn: PastEnd): 'say' | 'ignore' | 'go' {
  if (!offered || offered.from !== turn.from || offered.to !== turn.to || offered.dir !== turn.dir) return 'say';
  const since = turn.at - offered.at;
  // A clock that was set back gives no reason to move on, or to wait for ever.
  if (since < 0 || since >= OFFER_MS) return 'say';
  return since < STRAY_MS ? 'ignore' : 'go';
}
