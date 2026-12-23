import type { Position } from './types';

/**
 * The play order: the pages of a score in the order they are played, where that is not the order of the PDF.
 * With a repeat, a D.S. or a coda some pages come more than once ("1 2 3 4 5 3 4 5 6 7"), and every turn
 * forward goes to the next of them, so nobody has to turn back while playing.
 *
 * A place in the order is a step, counted from 0. The same page can be at several steps, so a reading
 * position carries its step with it (see Position). The rules are all here; the store keeps the step
 * (store/reading.ts), and the panel that sets the order up is components/PlayOrderPanel.tsx.
 */

/** More than anyone needs, and few enough to look through at every turn. */
export const MAX_STEPS = 1000;

const isPage = (page: unknown, count: number): page is number => Number.isInteger(page) && (page as number) >= 1 && (page as number) <= count;

/** The pages of a PDF as they come. */
export const pdfOrder = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

export const isPdfOrder = (order: readonly number[], count: number) => order.length === count && order.every((page, i) => page === i + 1);

/** A score's play order, or null when it is played in the order of the PDF. What is no page of the score is left out. */
export function orderOf(score: { pageCount: number; playOrder?: readonly number[] | null }): readonly number[] | null {
  const { playOrder, pageCount } = score;
  if (!playOrder?.length) return null;
  const order = playOrder.every((page) => isPage(page, pageCount)) ? playOrder : playOrder.filter((page) => isPage(page, pageCount));
  return order.length && !isPdfOrder(order, pageCount) ? order : null;
}

/** An order as it is kept with the score: not at all when it is the order of the PDF. */
export const toKeep = (order: readonly number[], count: number): number[] | undefined => (order.length && !isPdfOrder(order, count) ? [...order] : undefined);

/** The step that is played after (or before) this one, passing over pages that are cut. Null when there is none. */
export function stepBeside(order: readonly number[], step: number, dir: 1 | -1, cut: readonly number[] = []): number | null {
  for (let s = step + dir; s >= 0 && s < order.length; s += dir) if (!cut.includes(order[s])) return s;
  return null;
}

/** The step nearest to `near` that `fits`, the later one of two that are as near. Null when none does. */
function nearest(order: readonly number[], fits: (page: number) => boolean, near: number): number | null {
  let best: number | null = null;
  for (let s = 0; s < order.length; s++) if (fits(order[s]) && (best === null || Math.abs(s - near) <= Math.abs(best - near))) best = s;
  return best;
}

/**
 * Where in the order a page is: of the times it comes, the one nearest to the step `near`. So going to a
 * page by the slider, a bookmark or a bar number stays in the time through that the reader is in.
 * Null for a page the order does not have.
 */
export const stepOf = (order: readonly number[], page: number, near = 0) => nearest(order, (p) => p === page, near);

/**
 * The step a position is at. A step that does not fit the page (the order was changed, or the page was
 * reached without one) only tells where the reader was. Null on a page the order does not have.
 */
export function stepAt(order: readonly number[], at: Pick<Position, 'page' | 'step'>): number | null {
  if (at.step !== undefined && order[at.step] === at.page) return at.step;
  return stepOf(order, at.page, at.step ?? 0);
}

/** The left page of the two that are side by side. Pairs are those of the PDF: 1 and 2, 3 and 4. */
const pairOf = (page: number) => page - ((page - 1) % 2);

/** The step of a position where two pages are side by side: either page of the pair will do. */
function pairStepAt(order: readonly number[], at: Pick<Position, 'page' | 'step'>): number | null {
  const pair = pairOf(at.page);
  if (at.step !== undefined && order[at.step] !== undefined && pairOf(order[at.step]) === pair) return at.step;
  return nearest(order, (p) => pairOf(p) === pair, at.step ?? 0);
}

/** From a page the order does not have: on to the next page that it has, at the time through nearest to where the reader was. */
function backIntoOrder(order: readonly number[], from: number, at: Position, dir: 1 | -1, cut: readonly number[]): Position | null {
  const last = Math.max(...order);
  for (let page = from + dir; page >= 1 && page <= last; page += dir) {
    const step = cut.includes(page) ? null : stepOf(order, page, at.step ?? 0);
    if (step !== null) return { page, half: false, step };
  }
  return null;
}

/**
 * Where a page turn lands in a score that has a play order, or null at either end of the order: there the
 * piece ends, whichever page of the PDF that is. The same as `turned` in turning.ts otherwise: pages that are
 * cut are passed over, and a page whose last bars are carried over (`carried`) turns in one go, never by half.
 *
 * Two pages side by side stay the pairs of the PDF, as in a book, and a turn goes to the pair with the next
 * page to play that is not on screen already.
 */
export function turnedInOrder(order: readonly number[], pos: Position, dir: 1 | -1, spread: boolean, halfTurns: boolean, cut: readonly number[] = [], carried: (page: number) => boolean = () => false): Position | null {
  const at = (step: number | null, half = false): Position | null => (step === null ? null : { page: order[step], half, step });
  const played = (step: number) => !cut.includes(order[step]);

  if (spread) {
    const here = pairStepAt(order, pos);
    const pair = pairOf(pos.page);
    if (here === null) return backIntoOrder(order, dir === 1 ? pair + 1 : pair, pos, dir, cut);
    let to = here + dir;
    while (to >= 0 && to < order.length && !(played(to) && pairOf(order[to]) !== pair)) to += dir;
    if (to < 0 || to >= order.length) return null;
    // Going back, to where that pair came up: the first of its pages that is played there.
    while (dir === -1) {
      const before = stepBeside(order, to, -1, cut);
      if (before === null || pairOf(order[before]) !== pairOf(order[to])) break;
      to = before;
    }
    return at(to);
  }

  const here = stepAt(order, pos);
  if (here === null) return backIntoOrder(order, pos.page, pos, dir, cut);
  const next = stepBeside(order, here, dir, cut);
  if (!halfTurns) return at(next);
  // Half a page on shows the top of the next page. There is nothing to show where the same page comes again, or where its last bars are carried over.
  const byHalf = (step: number) => {
    const after = stepBeside(order, step, 1, cut);
    return after !== null && order[after] !== order[step] && !carried(order[step]);
  };
  if (dir === 1) return pos.half || !byHalf(here) ? at(next) : at(here, true);
  if (pos.half) return at(here);
  return next === null ? null : at(next, byHalf(next));
}

/** The page that the top half shows when a page is turned by half: the one played next. */
export function pageAfter(order: readonly number[], at: Pick<Position, 'page' | 'step'>, cut: readonly number[] = []): number | null {
  const here = stepAt(order, at);
  const next = here === null ? null : stepBeside(order, here, 1, cut);
  return next === null ? null : order[next];
}

/** Every page that comes straight after a page, over all the times it is played: one, unless a repeat ends on it. */
export function pagesAfter(order: readonly number[], page: number, cut: readonly number[] = []): number[] {
  const after = new Set<number>();
  order.forEach((p, step) => {
    const next = p === page ? stepBeside(order, step, 1, cut) : null;
    if (next !== null) after.add(order[next]);
  });
  return [...after];
}

/**
 * Bars brought forward (see carry.ts) show at the top of the next page, and with a play order that is the
 * next page in the order. This tells, for what a position puts on screen, which page takes them (`onto`) and
 * which page they come from: the one played just before it. Null when nothing is played before.
 */
export function broughtForward(order: readonly number[], at: Pick<Position, 'page' | 'step'>, spread: boolean, cut: readonly number[] = []): { from: number; onto: number } | null {
  let here = spread ? pairStepAt(order, at) : stepAt(order, at);
  if (here === null) return null;
  let before = stepBeside(order, here, -1, cut);
  // Of two pages side by side, the one that is played first there takes them.
  while (spread && before !== null && pairOf(order[before]) === pairOf(order[here])) {
    here = before;
    before = stepBeside(order, here, -1, cut);
  }
  return before === null ? null : { from: order[before], onto: order[here] };
}

/**
 * Which time through a page the reader is at, where it comes more than once: `time` of `of`.
 * With two pages side by side it is how often that pair has come up. Null where there is nothing to tell.
 */
export function timeThrough(order: readonly number[], at: Pick<Position, 'page' | 'step'>, spread: boolean, cut: readonly number[] = []): { time: number; of: number } | null {
  const here = spread ? pairStepAt(order, at) : stepAt(order, at);
  if (here === null) return null;
  let time = 0;
  let of = 0;
  if (!spread) {
    order.forEach((page, step) => {
      if (page !== at.page) return;
      of++;
      if (step <= here) time++;
    });
  } else {
    const pair = pairOf(at.page);
    let last = 0;
    order.forEach((page, step) => {
      if (cut.includes(page)) return;
      // The pair comes up anew when another was on screen in between.
      if (pairOf(page) === pair && last !== pair) {
        of++;
        if (step <= here) time++;
      }
      last = pairOf(page);
    });
  }
  return of > 1 ? { time: Math.max(1, time), of } : null;
}

/** "1st", "2nd", "3rd", "11th". */
export function ordinal(n: number): string {
  const tens = n % 100;
  const end = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${end}`;
}

/** "2nd time", for the page number and the page overview. */
export const timeName = (time: number) => `${ordinal(time)} time`;

/** The pages of the score that the order leaves out. */
export const notPlayed = (order: readonly number[], count: number) => pdfOrder(count).filter((page) => !order.includes(page));

// ---- Setting it up.

/** The pages `first` to `last` played again straight after the step `after`. */
export function withRepeat(order: readonly number[], first: number, last: number, after: number): number[] {
  const [a, b] = [Math.min(first, last), Math.max(first, last)];
  const again = Array.from({ length: b - a + 1 }, (_, i) => a + i);
  return [...order.slice(0, after + 1), ...again, ...order.slice(after + 1)];
}

/** One time that a page is played taken out. */
export const withoutStep = (order: readonly number[], step: number) => order.filter((_, s) => s !== step);

/** One time that a page is played moved to another place. */
export function withStepMoved(order: readonly number[], from: number, to: number): number[] {
  const next = [...order];
  if (from === to || from < 0 || to < 0 || from >= next.length || to >= next.length) return next;
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/**
 * The order in words, by the stretches of pages that follow each other: "1–5, back to 3–5, then 6–7".
 * A stretch that goes back and then runs on past where the music had got to is told in two parts, so
 * the end of the repeat can be seen.
 */
export function inWords(order: readonly number[]): string {
  const span = (a: number, b: number) => (a === b ? `${a}` : `${a}–${b}`);
  const parts: string[] = [];
  let furthest = 0;
  for (let start = 0; start < order.length; ) {
    let end = start;
    while (end + 1 < order.length && order[end + 1] === order[end] + 1) end++;
    const [a, b] = [order[start], order[end]];
    const back = start > 0 && a <= order[start - 1];
    if (start === 0) parts.push(span(a, b));
    else if (back && a <= furthest && b > furthest) parts.push(`back to ${span(a, furthest)}`, `then ${span(furthest + 1, b)}`);
    else parts.push(`${back ? 'back to' : 'then'} ${span(a, b)}`);
    furthest = Math.max(furthest, b);
    start = end + 1;
  }
  return parts.join(', ');
}

// ---- When the pages themselves change.

/** What becomes of a play order: the order to keep (none when it is the order of the PDF again), and whether it had to be given up (`lost`). */
export interface Kept {
  order?: number[];
  lost: boolean;
}

/**
 * The play order after the pages were edited. `from` tells for each page of the edited score which page it
 * was before, or null for one that was not in the score (a blank page, or a page of another score).
 *
 * Pages that were deleted leave the order, and pages that were moved or turned keep their places in it under
 * their new numbers. A page that was added, or copied, has no place in the order that anyone chose, and would
 * never come up: then the order is given up, and the score is played in the order of the PDF again.
 */
export function afterEdit(order: readonly number[] | null, from: readonly (number | null)[]): Kept {
  if (!order) return { lost: false };
  const now = new Map<number, number>();
  for (const [i, was] of from.entries()) {
    if (was === null || now.has(was)) return { lost: true };
    now.set(was, i + 1);
  }
  const next = order.flatMap((page) => now.get(page) ?? []);
  return { order: toKeep(next, from.length), lost: !next.length };
}

/**
 * The play order when another PDF takes the score's place, with `now` pages where there were `was`.
 * Everything stays on its page number, so the order does too. Pages the new PDF does not have leave it.
 * Pages it has more would never come up: then the order is given up.
 */
export function afterReplace(order: readonly number[] | null, was: number, now: number): Kept {
  if (!order) return { lost: false };
  if (now > was) return { lost: true };
  const next = order.filter((page) => page <= now);
  return { order: toKeep(next, now), lost: !next.length };
}

/** What a message says when the order was given up. */
export const ORDER_LOST = 'The play order no longer fits, so the pages are played in the order of the PDF again.';
