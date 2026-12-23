import { describe, expect, it } from 'vitest';
import { afterEdit, afterReplace, broughtForward, inWords, isPdfOrder, notPlayed, orderOf, ordinal, pageAfter, pagesAfter, pdfOrder, stepAt, stepBeside, stepOf, timeThrough, toKeep, turnedInOrder, withRepeat, withStepMoved, withoutStep } from '../../src/playOrder';
import { edge, entry, turnedIn } from '../../src/turning';
import type { Position, Score } from '../../src/types';

/** Seven pages with pages 3 to 5 repeated: steps 0 to 9. */
const REPEAT = [1, 2, 3, 4, 5, 3, 4, 5, 6, 7];
/** D.S. al Coda: back to pages 3 and 4, then on to the coda on page 7. */
const CODA = [1, 2, 3, 4, 5, 6, 3, 4, 7];

interface Turn {
  spread?: boolean;
  half?: boolean;
  cut?: number[];
  carried?: number[];
}
const show = (to: Position | null) => to && `${to.page}${to.half ? '½' : ''}@${to.step}`;
/** Where a turn lands, as "page@step" ("3½@2" for a half turn), from a place written the same way. */
const from = (order: number[], at: string, dir: 1 | -1, { spread = false, half = false, cut = [], carried = [] }: Turn = {}) => {
  const [page, step] = at.split('@');
  const pos: Position = { page: parseInt(page, 10), half: page.endsWith('½'), step: step === undefined ? undefined : Number(step) };
  return show(turnedInOrder(order, pos, dir, spread, half, cut, (p) => carried.includes(p)));
};
/** Every place a run of turns passes, from the first step to the end of the order. */
const walk = (order: number[], dir: 1 | -1, options: Turn = {}) => {
  const steps: string[] = [];
  let at = dir === 1 ? `${order[0]}@0` : `${order[order.length - 1]}@${order.length - 1}`;
  for (let n = 0; n < 50; n++) {
    steps.push(at.replace(/@\d+$/, ''));
    const next = from(order, at, dir, options);
    if (next === null) return steps.join(' ');
    at = next;
  }
  throw new Error('The turns never reach an end.');
};

describe('a score and its play order', () => {
  it('has none when nothing is set, or what is set is the order of the PDF', () => {
    expect(orderOf({ pageCount: 3 })).toBeNull();
    expect(orderOf({ pageCount: 3, playOrder: [] })).toBeNull();
    expect(orderOf({ pageCount: 3, playOrder: [1, 2, 3] })).toBeNull();
    expect(orderOf({ pageCount: 7, playOrder: REPEAT })).toBe(REPEAT);
  });
  it('leaves out what is no page of the score', () => {
    expect(orderOf({ pageCount: 3, playOrder: [1, 2, 9, 2, 0, 3, 1.5] })).toEqual([1, 2, 2, 3]);
    expect(orderOf({ pageCount: 3, playOrder: [1, 2, 3, 4] })).toBeNull();
  });
  it('is kept only when it is not the order of the PDF', () => {
    expect(toKeep([1, 2, 3], 3)).toBeUndefined();
    expect(toKeep([], 3)).toBeUndefined();
    expect(toKeep([1, 2], 3)).toEqual([1, 2]);
    expect(isPdfOrder(pdfOrder(5), 5)).toBe(true);
  });
});

describe('where a page is in the order', () => {
  it('is the time through nearest to where the reader is', () => {
    // Page 5 comes at steps 4 and 7.
    expect(stepOf(REPEAT, 5)).toBe(4);
    expect(stepOf(REPEAT, 5, 6)).toBe(7);
    expect(stepOf(REPEAT, 5, 9)).toBe(7);
    // Back to page 3 from page 4 the first time is the first time, and from the second time the second.
    expect(stepOf(REPEAT, 3, 3)).toBe(2);
    expect(stepOf(REPEAT, 3, 6)).toBe(5);
  });
  it('is the later of two that are as near', () => expect(stepOf([1, 2, 3, 2, 1], 1, 2)).toBe(4));
  it('is nowhere for a page the order does not have', () => expect(stepOf(CODA, 8)).toBeNull());
  it('is the step of the position when that fits its page, and the nearest otherwise', () => {
    expect(stepAt(REPEAT, { page: 4, step: 6 })).toBe(6);
    expect(stepAt(REPEAT, { page: 4, step: 3 })).toBe(3);
    expect(stepAt(REPEAT, { page: 4 })).toBe(3);
    expect(stepAt(REPEAT, { page: 4, step: 9 })).toBe(6);
    expect(stepAt(REPEAT, { page: 4, step: 99 })).toBe(6);
    expect(stepAt(CODA, { page: 8, step: 2 })).toBeNull();
  });
  it('passes over cut pages to the step beside', () => {
    expect(stepBeside(REPEAT, 4, 1)).toBe(5);
    expect(stepBeside(REPEAT, 4, 1, [3])).toBe(6);
    expect(stepBeside(REPEAT, 5, -1, [5, 4])).toBe(2);
    expect(stepBeside(REPEAT, 9, 1)).toBeNull();
    expect(stepBeside(REPEAT, 0, -1)).toBeNull();
  });
});

describe('turning with a play order', () => {
  it('goes through the repeat forwards, and ends at the end of the order', () => {
    expect(walk(REPEAT, 1)).toBe('1 2 3 4 5 3 4 5 6 7');
    expect(from(REPEAT, '5@4', 1)).toBe('3@5');
    expect(from(REPEAT, '5@7', 1)).toBe('6@8');
    expect(from(REPEAT, '7@9', 1)).toBeNull();
  });
  it('goes the same way back', () => {
    expect(walk(REPEAT, -1)).toBe('7 6 5 4 3 5 4 3 2 1');
    expect(from(REPEAT, '3@5', -1)).toBe('5@4');
    expect(from(REPEAT, '3@2', -1)).toBe('2@1');
    expect(from(REPEAT, '1@0', -1)).toBeNull();
  });
  it('ends where the order ends, whichever page of the PDF that is', () => {
    // D.C. al Fine: the piece ends on page 2.
    expect(walk([1, 2, 3, 1, 2], 1)).toBe('1 2 3 1 2');
    expect(from([1, 2, 3, 1, 2], '2@4', 1)).toBeNull();
    expect(from([1, 2, 3, 1, 2], '2@1', 1)).toBe('3@2');
    // And starts where the order starts.
    expect(from([3, 1, 2], '3@0', -1)).toBeNull();
  });
  it('takes a position without a step as the first time through', () => {
    expect(from(REPEAT, '5', 1)).toBe('3@5');
    expect(from(REPEAT, '3', -1)).toBe('2@1');
  });
  it('passes over pages that are cut, each time they come', () => {
    expect(walk(REPEAT, 1, { cut: [4] })).toBe('1 2 3 5 3 5 6 7');
    expect(walk(REPEAT, -1, { cut: [4] })).toBe('7 6 5 3 5 3 2 1');
    expect(from(REPEAT, '6@8', 1, { cut: [7] })).toBeNull();
  });
  it('carries on from a cut page that was gone to another way', () => {
    expect(from(REPEAT, '4@6', 1, { cut: [4] })).toBe('5@7');
    expect(from(REPEAT, '4@6', -1, { cut: [4] })).toBe('3@5');
  });
  it('comes back into the order from a page it does not have, near where the reader was', () => {
    // CODA leaves page 8 out, and here page 5 as well.
    const order = [1, 2, 3, 4, 6, 3, 4, 7];
    expect(from(order, '5@1', 1)).toBe('6@4');
    expect(from(order, '5@1', -1)).toBe('4@3');
    expect(from(order, '5@7', -1)).toBe('4@6');
    expect(from(order, '8@2', -1)).toBe('7@7');
    expect(from(order, '8@2', 1)).toBeNull();
    expect(from(order, '5', 1, { cut: [6] })).toBe('7@7');
  });
  it('plays a page twice in a row', () => {
    expect(walk([1, 2, 2, 3], 1)).toBe('1 2 2 3');
    expect(from([1, 2, 2, 3], '2@1', 1)).toBe('2@2');
    expect(from([1, 2, 2, 3], '2@2', -1)).toBe('2@1');
  });
});

describe('half-page turns with a play order', () => {
  it('show the top of the next page in the order', () => {
    expect(walk(REPEAT, 1, { half: true })).toBe('1 1½ 2 2½ 3 3½ 4 4½ 5 5½ 3 3½ 4 4½ 5 5½ 6 6½ 7');
    expect(from(REPEAT, '5@4', 1, { half: true })).toBe('5½@4');
    expect(from(REPEAT, '5½@4', 1, { half: true })).toBe('3@5');
    expect(walk(REPEAT, -1, { half: true })).toBe('7 6½ 6 5½ 5 4½ 4 3½ 3 5½ 5 4½ 4 3½ 3 2½ 2 1½ 1');
  });
  it('turn in one go where the same page comes again, or its last bars are carried over', () => {
    expect(walk([1, 2, 2, 3], 1, { half: true })).toBe('1 1½ 2 2 2½ 3');
    expect(walk([1, 2, 2, 3], -1, { half: true })).toBe('3 2½ 2 2 1½ 1');
    expect(walk(REPEAT, 1, { half: true, carried: [5] })).toBe('1 1½ 2 2½ 3 3½ 4 4½ 5 3 3½ 4 4½ 5 6 6½ 7');
    expect(from(REPEAT, '3@5', -1, { half: true, carried: [5] })).toBe('5@4');
  });
  it('pass over cut pages', () => expect(walk([1, 2, 3, 2, 3], 1, { half: true, cut: [2] })).toBe('1 1½ 3 3'));
});

describe('two pages side by side with a play order', () => {
  it('stay the pairs of the PDF, and a turn brings the pair with the next page to play', () => {
    // 1-2, 3-4, 5-6 for page 5, back to 3-4, 5-6 again for pages 5 and 6, then 7.
    expect(walk(REPEAT, 1, { spread: true })).toBe('1 3 5 3 5 7');
    expect(from(REPEAT, '1@0', 1, { spread: true })).toBe('3@2');
    expect(from(REPEAT, '3@2', 1, { spread: true })).toBe('5@4');
    expect(from(REPEAT, '5@4', 1, { spread: true })).toBe('3@5');
    expect(from(REPEAT, '3@5', 1, { spread: true })).toBe('5@7');
    expect(from(REPEAT, '5@7', 1, { spread: true })).toBe('7@9');
    expect(from(REPEAT, '7@9', 1, { spread: true })).toBeNull();
  });
  it('go back to where a pair came up', () => {
    expect(walk(REPEAT, -1, { spread: true })).toBe('7 5 3 5 3 1');
    expect(from(REPEAT, '7@9', -1, { spread: true })).toBe('5@7');
    expect(from(REPEAT, '5@7', -1, { spread: true })).toBe('3@5');
    expect(from(REPEAT, '3@5', -1, { spread: true })).toBe('5@4');
    expect(from(REPEAT, '5@4', -1, { spread: true })).toBe('3@2');
  });
  it('count either page of the pair as being there', () => {
    expect(from(REPEAT, '4@3', 1, { spread: true })).toBe('5@4');
    expect(from(REPEAT, '6@8', 1, { spread: true })).toBe('7@9');
    // Page 6 the first time: on screen beside page 5, though it is not played then.
    expect(from(REPEAT, '6@4', 1, { spread: true })).toBe('3@5');
    expect(from(REPEAT, '4', -1, { spread: true })).toBe('1@0');
  });
  it('do not turn for a repeat that is on screen whole', () => {
    expect(walk([1, 2, 1, 2, 3, 4], 1, { spread: true })).toBe('1 3');
    expect(walk([1, 2, 2, 3], 1, { spread: true })).toBe('1 3');
  });
  it('pass over a pair only when both its pages are cut', () => {
    expect(walk(REPEAT, 1, { spread: true, cut: [3] })).toBe('1 4 5 4 5 7');
    expect(walk(REPEAT, 1, { spread: true, cut: [3, 4] })).toBe('1 5 7');
  });
  it('come back into the order from a pair it does not have', () => {
    const order = [1, 2, 5, 6, 1, 2, 7];
    expect(from(order, '3@0', 1, { spread: true })).toBe('5@2');
    expect(from(order, '4@5', -1, { spread: true })).toBe('2@5');
  });
});

describe('turning by the score', () => {
  const score = (extra: Partial<Score> = {}): Score => ({ id: 's', name: 'S', pageCount: 7, addedAt: 0, bytes: 0, lastPage: 1, bookmarks: [], links: [], ...extra });
  it('follows the play order where there is one, and the PDF where there is not', () => {
    expect(turnedIn(score({ playOrder: REPEAT }), { page: 5, half: false }, 1, false, false)).toEqual({ page: 3, half: false, step: 5 });
    expect(turnedIn(score(), { page: 5, half: false }, 1, false, false)).toEqual({ page: 6, half: false });
    expect(turnedIn(score({ playOrder: pdfOrder(7) }), { page: 5, half: false, step: 4 }, 1, false, false)).toEqual({ page: 6, half: false });
    expect(turnedIn(score({ playOrder: REPEAT, cutPages: [3] }), { page: 5, half: false, step: 4 }, 1, false, false)).toEqual({ page: 4, half: false, step: 6 });
  });
  it('enters a score at the first step that is played, or the last', () => {
    expect(entry(score({ playOrder: [3, 1, 2, 3, 2], cutPages: [3] }), 1)).toEqual({ page: 1, half: false, step: 1 });
    expect(entry(score({ playOrder: [3, 1, 2, 3, 2, 3], cutPages: [3] }), -1)).toEqual({ page: 2, half: false, step: 4 });
    expect(entry(score({ cutPages: [1, 7] }), 1)).toEqual({ page: 2, half: false });
    expect(entry(score({ cutPages: [1, 7] }), -1)).toEqual({ page: 6, half: false });
  });
  it('has the ends of the play order as the ends of the piece', () => {
    expect(edge(score({ playOrder: [3, 1, 2, 3, 2] }), -1)).toEqual({ page: 3, half: false, step: 0 });
    expect(edge(score({ playOrder: [3, 1, 2, 3, 2] }), 1)).toEqual({ page: 2, half: false, step: 4 });
    expect(edge(score(), -1)).toEqual({ page: 1, half: false });
    expect(edge(score(), 1)).toEqual({ page: 7, half: false });
  });
  it('keeps to the order of the PDF where the pages scroll', () => {
    expect(edge(score({ playOrder: [3, 1, 2, 3, 2] }), 1, true)).toEqual({ page: 7, half: false });
    expect(edge(score({ playOrder: [3, 1, 2, 3, 2] }), -1, true)).toEqual({ page: 1, half: false });
    expect(entry(score({ playOrder: [3, 1, 2, 3, 2], cutPages: [1] }), 1, true)).toEqual({ page: 2, half: false });
    expect(entry(score({ playOrder: [3, 1, 2, 3, 2] }), -1, true)).toEqual({ page: 7, half: false });
  });
});

describe('the page that comes next', () => {
  it('is the next in the order, for the time through the reader is at', () => {
    expect(pageAfter(REPEAT, { page: 5, step: 4 })).toBe(3);
    expect(pageAfter(REPEAT, { page: 5, step: 7 })).toBe(6);
    expect(pageAfter(REPEAT, { page: 5, step: 4 }, [3])).toBe(4);
    expect(pageAfter(REPEAT, { page: 7, step: 9 })).toBeNull();
    expect(pageAfter(CODA, { page: 8 })).toBeNull();
  });
  it('is one page or, where a repeat ends, two', () => {
    expect(pagesAfter(REPEAT, 5)).toEqual([3, 6]);
    expect(pagesAfter(REPEAT, 4)).toEqual([5]);
    expect(pagesAfter(REPEAT, 7)).toEqual([]);
    expect(pagesAfter(REPEAT, 2, [3])).toEqual([4]);
  });
});

describe('bars brought forward with a play order', () => {
  it('show on the page that is played next, from the page played before it', () => {
    expect(broughtForward(REPEAT, { page: 3, step: 2 }, false)).toEqual({ from: 2, onto: 3 });
    expect(broughtForward(REPEAT, { page: 3, step: 5 }, false)).toEqual({ from: 5, onto: 3 });
    expect(broughtForward(REPEAT, { page: 6, step: 8 }, false)).toEqual({ from: 5, onto: 6 });
    expect(broughtForward(REPEAT, { page: 1, step: 0 }, false)).toBeNull();
    expect(broughtForward(REPEAT, { page: 5, step: 4 }, false, [4])).toEqual({ from: 3, onto: 5 });
    expect(broughtForward([1, 2, 2, 3], { page: 2, step: 2 }, false)).toEqual({ from: 2, onto: 2 });
  });
  it('show on the first page played of two side by side, from the pair before', () => {
    expect(broughtForward(REPEAT, { page: 3, step: 5 }, true)).toEqual({ from: 5, onto: 3 });
    expect(broughtForward(REPEAT, { page: 4, step: 6 }, true)).toEqual({ from: 5, onto: 3 });
    expect(broughtForward(REPEAT, { page: 5, step: 7 }, true)).toEqual({ from: 4, onto: 5 });
    expect(broughtForward(REPEAT, { page: 2, step: 1 }, true)).toBeNull();
    // Page 3 is cut: page 4 is the first that is played there.
    expect(broughtForward(REPEAT, { page: 4, step: 3 }, true, [3])).toEqual({ from: 2, onto: 4 });
  });
});

describe('which time through', () => {
  it('is told for a page that comes more than once', () => {
    expect(timeThrough(REPEAT, { page: 3, step: 2 }, false)).toEqual({ time: 1, of: 2 });
    expect(timeThrough(REPEAT, { page: 3, step: 5 }, false)).toEqual({ time: 2, of: 2 });
    expect(timeThrough(REPEAT, { page: 3 }, false)).toEqual({ time: 1, of: 2 });
    expect(timeThrough([1, 1, 1], { page: 1, step: 2 }, false)).toEqual({ time: 3, of: 3 });
  });
  it('is not told for a page that comes once, or not at all', () => {
    expect(timeThrough(REPEAT, { page: 6, step: 8 }, false)).toBeNull();
    expect(timeThrough(CODA, { page: 8 }, false)).toBeNull();
  });
  it('counts how often the pair came up, with two pages side by side', () => {
    expect(timeThrough(REPEAT, { page: 3, step: 2 }, true)).toEqual({ time: 1, of: 2 });
    expect(timeThrough(REPEAT, { page: 4, step: 6 }, true)).toEqual({ time: 2, of: 2 });
    // Pages 5 and 6 come up twice, though page 6 is played once.
    expect(timeThrough(REPEAT, { page: 6, step: 8 }, true)).toEqual({ time: 2, of: 2 });
    expect(timeThrough(REPEAT, { page: 1, step: 0 }, true)).toBeNull();
    expect(timeThrough([1, 2, 1, 2, 3], { page: 1, step: 2 }, true)).toBeNull();
  });
  it('has a name', () => expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 103].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '103rd']));
});

describe('setting an order up', () => {
  it('repeats a stretch of pages after a step', () => {
    expect(withRepeat(pdfOrder(7), 3, 5, 4)).toEqual(REPEAT);
    expect(withRepeat(pdfOrder(7), 5, 3, 4)).toEqual(REPEAT);
    expect(withRepeat(pdfOrder(7), 3, 4, 5)).toEqual([1, 2, 3, 4, 5, 6, 3, 4, 7]);
    expect(withRepeat([1, 2], 2, 2, -1)).toEqual([2, 1, 2]);
  });
  it('takes one time out, and moves one', () => {
    expect(withoutStep(REPEAT, 5)).toEqual([1, 2, 3, 4, 5, 4, 5, 6, 7]);
    expect(withStepMoved([1, 2, 3, 4], 3, 0)).toEqual([4, 1, 2, 3]);
    expect(withStepMoved([1, 2, 3, 4], 0, 2)).toEqual([2, 3, 1, 4]);
    expect(withStepMoved([1, 2, 3, 4], 1, 9)).toEqual([1, 2, 3, 4]);
  });
  it('tells which pages are left out', () => {
    expect(notPlayed(REPEAT, 7)).toEqual([]);
    expect(notPlayed(CODA, 9)).toEqual([8, 9]);
  });
  it('is told in words', () => {
    expect(inWords(REPEAT)).toBe('1–5, back to 3–5, then 6–7');
    expect(inWords(CODA)).toBe('1–6, back to 3–4, then 7');
    expect(inWords([1, 2, 3, 1, 2])).toBe('1–3, back to 1–2');
    expect(inWords([1, 2, 2, 3])).toBe('1–2, back to 2, then 3');
    expect(inWords([1, 2, 5, 6])).toBe('1–2, then 5–6');
    expect(inWords([3])).toBe('3');
    expect(inWords([1, 2, 3, 4, 5, 2, 3, 5])).toBe('1–5, back to 2–3, then 5');
    expect(inWords([3, 2, 1])).toBe('3, back to 2, back to 1');
  });
});

describe('when the pages are edited', () => {
  it('nothing happens to a score without a play order', () => expect(afterEdit(null, [2, 1, null])).toEqual({ lost: false }));
  it('a deleted page leaves the order, and the others are numbered anew', () => {
    // Page 4 of 7 is deleted.
    expect(afterEdit(REPEAT, [1, 2, 3, 5, 6, 7])).toEqual({ order: [1, 2, 3, 4, 3, 4, 5, 6], lost: false });
  });
  it('pages that are moved keep their places in the order', () => {
    // Pages 2 and 3 change places in the PDF. What is played stays the same.
    expect(afterEdit([1, 2, 3, 2, 3, 4], [1, 3, 2, 4])).toEqual({ order: [1, 3, 2, 3, 2, 4], lost: false });
  });
  it('an order that was there to put the pages right is no longer needed once they are', () => {
    expect(afterEdit([1, 3, 2, 4], [1, 3, 2, 4])).toEqual({ order: undefined, lost: false });
    // It left page 3 out, and page 3 is deleted.
    expect(afterEdit([1, 2, 4], [1, 2, 4])).toEqual({ order: undefined, lost: false });
    expect(afterEdit([1, 2, 3, 2, 4], [1, 2, 4])).toEqual({ order: [1, 2, 2, 3], lost: false });
  });
  it('is given up when a page is added or copied, which has no place in it', () => {
    expect(afterEdit(REPEAT, [1, 2, null, 3, 4, 5, 6, 7])).toEqual({ lost: true });
    expect(afterEdit(REPEAT, [1, 2, 3, 3, 4, 5, 6, 7])).toEqual({ lost: true });
  });
  it('is given up when none of its pages are left', () => expect(afterEdit([2, 3, 2], [1])).toEqual({ order: undefined, lost: true }));
});

describe('when another PDF takes the place of the score', () => {
  it('stays as it is with as many pages', () => expect(afterReplace(REPEAT, 7, 7)).toEqual({ order: REPEAT, lost: false }));
  it('loses the pages the new PDF does not have', () => {
    expect(afterReplace(REPEAT, 7, 5)).toEqual({ order: [1, 2, 3, 4, 5, 3, 4, 5], lost: false });
    expect(afterReplace([1, 2, 3, 4, 7, 5], 7, 4)).toEqual({ order: undefined, lost: false });
    expect(afterReplace([6, 7, 6], 7, 2)).toEqual({ order: undefined, lost: true });
  });
  it('is given up when the new PDF has more pages, which would never come up', () => expect(afterReplace(REPEAT, 7, 9)).toEqual({ lost: true }));
  it('nothing happens to a score without a play order', () => expect(afterReplace(null, 7, 9)).toEqual({ lost: false }));
});
