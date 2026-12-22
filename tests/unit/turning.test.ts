import { describe, expect, it } from 'vitest';
import { titleFromFile } from '../../src/titles';
import { OFFER_MS, pageBeside, pastEnd, scoreBeyond, STRAY_MS, turned, type PastEnd } from '../../src/turning';

interface Turn {
  spread?: boolean;
  half?: boolean;
  cut?: number[];
  carried?: number[];
}
/** Where a turn in a score of ten pages lands: "4", "3½" for a half turn, or null when the score ends there. */
const from = (at: string, dir: 1 | -1, { spread = false, half = false, cut = [], carried = [] }: Turn = {}) => {
  const to = turned({ page: parseInt(at, 10), half: at.endsWith('½') }, dir, 10, spread, half, cut, (p) => carried.includes(p));
  return to && `${to.page}${to.half ? '½' : ''}`;
};

describe('turning a page', () => {
  it('goes one page on or back, and stops at the ends', () => {
    for (let page = 1; page <= 10; page++) {
      expect(from(String(page), 1)).toBe(page === 10 ? null : String(page + 1));
      expect(from(String(page), -1)).toBe(page === 1 ? null : String(page - 1));
    }
  });
  it('passes over pages that are cut', () => {
    expect(from('3', 1, { cut: [4, 5] })).toBe('6');
    expect(from('6', -1, { cut: [4, 5] })).toBe('3');
  });
  it('ends the score when only cut pages are left', () => {
    expect(from('9', 1, { cut: [10] })).toBeNull();
    expect(from('2', -1, { cut: [1] })).toBeNull();
    expect(from('9', 1, { cut: [10], half: true })).toBeNull();
  });
});

describe('with two pages side by side', () => {
  it('turns both', () => {
    expect(from('3', 1, { spread: true })).toBe('5');
    expect(from('4', 1, { spread: true })).toBe('5');
    expect(from('5', -1, { spread: true })).toBe('3');
    expect(from('9', 1, { spread: true })).toBeNull();
    expect(from('2', -1, { spread: true })).toBeNull();
  });
  it('skips a pair only when both pages are cut', () => {
    expect(from('3', 1, { spread: true, cut: [5, 6] })).toBe('7');
    expect(from('7', -1, { spread: true, cut: [5, 6] })).toBe('3');
    expect(from('3', 1, { spread: true, cut: [5] })).toBe('5');
  });
});

describe('by half pages', () => {
  it('shows half of the next page first', () => {
    expect(from('3', 1, { half: true })).toBe('3½');
    expect(from('3½', 1, { half: true })).toBe('4');
    expect(from('4', -1, { half: true })).toBe('3½');
    expect(from('3½', -1, { half: true })).toBe('3');
  });
  it('lands past a cut', () => {
    expect(from('3', 1, { half: true, cut: [4] })).toBe('3½');
    expect(from('3½', 1, { half: true, cut: [4] })).toBe('5');
    expect(from('5', -1, { half: true, cut: [4] })).toBe('3½');
  });
  it('turns in one go from a page whose last bars are brought forward', () => {
    expect(from('3', 1, { half: true, carried: [3] })).toBe('4');
    expect(from('4', -1, { half: true, carried: [3] })).toBe('3');
    expect(from('4', 1, { half: true, carried: [3] })).toBe('4½');
  });
});

it('finds the page played before or after another', () => {
  expect(pageBeside(3, 1, 10)).toBe(4);
  expect(pageBeside(3, 1, 10, [4, 5])).toBe(6);
  expect(pageBeside(1, -1, 10)).toBeNull();
  // From outside the score: its first and last page that is played.
  expect(pageBeside(0, 1, 10, [1])).toBe(2);
  expect(pageBeside(11, -1, 10, [10])).toBe(9);
});

it.each([
  ['Cello-Suite_No-1.pdf', 'Cello Suite No 1'],
  ['Saint-Saëns The Swan.PDF', 'Saint-Saëns The Swan'],
  ['.pdf', '.pdf'],
])('makes a title of the file name %s', (file, title) => expect(titleFromFile(file)).toBe(title));

describe('the score beyond the end of this one', () => {
  const tabs = ['a', 'b', 'c'];
  it('is the next tab, or the one before', () => {
    expect(scoreBeyond('a', 1, tabs, null)).toEqual({ id: 'b', again: false });
    expect(scoreBeyond('b', -1, tabs, null)).toEqual({ id: 'a', again: false });
  });
  it('is none past the last tab or before the first', () => {
    expect(scoreBeyond('c', 1, tabs, null)).toBeNull();
    expect(scoreBeyond('a', -1, tabs, null)).toBeNull();
  });
  it('follows a setlist in its own order, and tells when a score comes round again', () => {
    const order = ['b', 'a', 'b', 'c'];
    expect(scoreBeyond('b', 1, tabs, { order, at: 0 })).toEqual({ id: 'a', runAt: 1, again: false });
    expect(scoreBeyond('a', 1, tabs, { order, at: 1 })).toEqual({ id: 'b', runAt: 2, again: true });
    expect(scoreBeyond('b', 1, tabs, { order, at: 2 })).toEqual({ id: 'c', runAt: 3, again: false });
    expect(scoreBeyond('c', 1, tabs, { order, at: 3 })).toBeNull();
    // Going back from the second time round leads to what was played before it, not to the tab on the left.
    expect(scoreBeyond('b', -1, tabs, { order, at: 2 })).toEqual({ id: 'a', runAt: 1, again: false });
    expect(scoreBeyond('b', -1, tabs, { order, at: 0 })).toBeNull();
  });
  it('plays a score again straight away when the setlist lists it twice running', () => {
    expect(scoreBeyond('a', 1, tabs, { order: ['a', 'a', 'b'], at: 0 })).toEqual({ id: 'a', runAt: 1, again: true });
  });
  it('passes over a score of the setlist whose tab was closed', () => {
    expect(scoreBeyond('a', 1, ['a', 'c'], { order: ['a', 'b', 'c'], at: 0 })).toEqual({ id: 'c', runAt: 2, again: false });
  });
  it('finds its place in the setlist again after a tab was chosen by hand', () => {
    expect(scoreBeyond('c', -1, tabs, { order: ['a', 'b', 'c'], at: 0 })).toEqual({ id: 'b', runAt: 1, again: false });
  });
  it('goes by the tabs from a score that is not in the setlist', () => {
    expect(scoreBeyond('c', -1, ['a', 'b', 'c'], { order: ['a', 'b'], at: 0 })).toEqual({ id: 'b', again: false });
  });
});

describe('a turn past the end of a score', () => {
  const first: PastEnd = { from: 'brahms', to: 'dvorak', dir: 1, at: 50_000 };
  /** What a turn does that comes `ms` after the first one, which was answered with the name of the next score. */
  const after = (ms: number, change: Partial<PastEnd> = {}) => pastEnd(first, { ...first, at: first.at + ms, ...change });

  it('only says what comes next the first time', () => {
    expect(pastEnd(null, first)).toBe('say');
  });
  it('moves on when it is made again', () => {
    expect(after(STRAY_MS)).toBe('go');
    expect(after(2000)).toBe('go');
    expect(after(OFFER_MS - 1)).toBe('go');
  });
  it('is ignored when it follows at once: the same tap landing twice', () => {
    expect(after(0)).toBe('ignore');
    expect(after(150)).toBe('ignore');
    expect(after(STRAY_MS - 1)).toBe('ignore');
  });
  it('is a first turn again once the offer has run out', () => {
    expect(after(OFFER_MS)).toBe('say');
    expect(after(60_000)).toBe('say');
  });
  it('is a first turn when it goes the other way, or from or to another score', () => {
    expect(after(2000, { dir: -1 })).toBe('say');
    expect(after(2000, { from: 'elgar' })).toBe('say');
    expect(after(2000, { to: 'elgar' })).toBe('say');
    // Not even a stray tap is swallowed then: it is the first to ask about that score.
    expect(after(100, { dir: -1 })).toBe('say');
  });
  it('does not move on, or wait for ever, when the clock was set back', () => {
    expect(after(-1)).toBe('say');
    expect(after(-3_600_000)).toBe('say');
  });
});
