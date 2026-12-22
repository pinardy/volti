import { describe, expect, it } from 'vitest';
import { afterJump, inView, isOver, turnsBetween, type Reading, type WayBack } from '../../src/wayBack';

const at = (page: number, half = false) => ({ page, half });
/** The way back from page `from` after a jump that landed on page `landed`. */
const way = (from: number, landed: number, more: Partial<WayBack> = {}): WayBack => ({ scoreId: 'a', rev: 0, from: at(from), landed: at(landed), ...more });
/** Reading the score the way back is in, at this page. */
const reading = (page: number, more: Partial<Reading> = {}): Reading => ({ activeId: 'a', rev: 0, position: at(page), spread: false, locked: false, ...more });

describe('what is on screen', () => {
  it('is one page, or the pair that a page is in', () => {
    expect(inView(at(7), at(7), false)).toBe(true);
    expect(inView(at(7), at(8), false)).toBe(false);
    expect(inView(at(7), at(8), true)).toBe(true);
    expect(inView(at(8), at(7), true)).toBe(true);
    expect(inView(at(8), at(9), true)).toBe(false);
  });
  it('is the same page with its top half turned', () => {
    expect(inView(at(7, true), at(7), false)).toBe(true);
  });
  it('is a turn away for each page, and for each pair of two side by side', () => {
    expect(turnsBetween(at(3), at(5), false)).toBe(2);
    expect(turnsBetween(at(5), at(3), false)).toBe(2);
    expect(turnsBetween(at(3), at(4), true)).toBe(0);
    expect(turnsBetween(at(4), at(5), true)).toBe(1);
    expect(turnsBetween(at(2), at(7), true)).toBe(3);
  });
});

describe('the way back after a jump', () => {
  it('leads to where the reader was, half-turned page and all', () => {
    expect(afterJump(null, 'a', 0, at(7, true), at(50), false)).toEqual({ scoreId: 'a', rev: 0, from: at(7, true), landed: at(50) });
  });
  it('is not offered while that place is still on screen', () => {
    expect(afterJump(null, 'a', 0, at(7), at(7), false)).toBeNull();
    expect(afterJump(null, 'a', 0, at(7), at(8), true)).toBeNull();
    expect(afterJump(null, 'a', 0, at(7), at(8), false)).not.toBeNull();
  });
  it('keeps the first place through further jumps', () => {
    const first = afterJump(null, 'a', 0, at(7), at(50), false);
    const second = afterJump(first, 'a', 0, at(51), at(20), false);
    expect(second).toEqual({ scoreId: 'a', rev: 0, from: at(7), landed: at(20) });
  });
  it('is over when a further jump lands where the reader was', () => {
    expect(afterJump(way(7, 50), 'a', 0, at(50), at(7), false)).toBeNull();
  });
  it('starts afresh in another score, or once the pages were edited', () => {
    expect(afterJump(way(7, 50), 'b', 0, at(3), at(9), false)?.from).toEqual(at(3));
    expect(afterJump(way(7, 50), 'a', 1, at(3), at(9), false)?.from).toEqual(at(3));
  });
});

describe('the way back is over', () => {
  it('not where the jump landed, nor a page turn from there', () => {
    expect(isOver(way(7, 50), reading(50))).toBe(false);
    expect(isOver(way(7, 50), reading(51))).toBe(false);
    expect(isOver(way(7, 50), reading(49))).toBe(false);
  });
  it('two page turns on from where the jump landed, either way', () => {
    expect(isOver(way(7, 50), reading(52))).toBe(true);
    expect(isOver(way(7, 50), reading(48))).toBe(true);
  });
  it('two pairs on with two pages side by side', () => {
    expect(isOver(way(1, 9), reading(11, { spread: true }))).toBe(false);
    expect(isOver(way(1, 9), reading(12, { spread: true }))).toBe(false);
    expect(isOver(way(1, 9), reading(13, { spread: true }))).toBe(true);
  });
  it('when the reader is back where they were by other means', () => {
    expect(isOver(way(7, 8), reading(7))).toBe(true);
    expect(isOver(way(7, 9), reading(8, { spread: true }))).toBe(true);
  });
  it('with another score on screen, or none', () => {
    expect(isOver(way(7, 50), reading(50, { activeId: 'b' }))).toBe(true);
    expect(isOver(way(7, 50), reading(50, { activeId: null }))).toBe(true);
  });
  it('once the pages were edited, and under the performance lock', () => {
    expect(isOver(way(7, 50), reading(50, { rev: 1 }))).toBe(true);
    expect(isOver(way(7, 50), reading(50, { locked: true }))).toBe(true);
  });
});
