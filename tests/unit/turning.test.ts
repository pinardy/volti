import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';

// Just enough of a browser for the store and the PDF code it reaches to load.
vi.hoisted(() => {
  vi.stubGlobal('document', { baseURI: 'http://localhost/', addEventListener() {} });
  vi.stubGlobal('window', new EventTarget());
});
const { pageBeside, titleFromFile, turned } = await import('../../src/store');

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
