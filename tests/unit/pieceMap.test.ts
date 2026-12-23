import { describe, expect, it } from 'vitest';
import { along, LABEL_GAP, labelLeft, labelsShown, pageAt, pieceMap, SNAP, THUMB, wordsAt, xOfPage } from '../../src/pieceMap';
import type { Bookmark, Flag, Place } from '../../src/types';

let id = 0;
const mark = (label: string, page: number, y = 60, x = 40): Place => ({ id: String(id++), label, page, x, y });
const flag = (page: number, done?: number): Flag => ({ id: String(id++), page, x: 100, y: 100, at: 1, done });
const bookmark = (page: number, title = `Page ${page}`): Bookmark => ({ id: String(id++), page, title });

describe('where a page is on the slider', () => {
  it('runs from the first page to the last', () => {
    expect(along(1, 24)).toBe(0);
    expect(along(24, 24)).toBe(1);
    expect(along(12.5, 24)).toBe(0.5);
    expect(along(1, 1)).toBe(0);
  });
  it('is where the middle of the thumb is, which stops half a thumb short of either end', () => {
    expect(xOfPage(1, 24, 484)).toBe(THUMB / 2);
    expect(xOfPage(24, 24, 484)).toBe(484 - THUMB / 2);
    expect(xOfPage(2, 24, 484)).toBe(THUMB / 2 + 20);
  });
});

describe('the map of a piece', () => {
  it('has each letter at its page, from the start of the piece to its end, and leaves the bar numbers out', () => {
    const map = pieceMap({ pageCount: 24, places: [mark('C', 9), mark('17', 2), mark('A', 2), mark('Coda', 20), mark('B', 5)] });
    expect(map.letters.map((l) => [l.label, l.page, l.at])).toEqual([['A', 2, 2], ['B', 5, 5], ['C', 9, 9], ['Coda', 20, 20]]);
    expect([...map.letterPages]).toEqual([2, 5, 9, 20]);
  });
  it('gives several letters on one page a place each in the stretch of that page, in the order they are on the page', () => {
    const map = pieceMap({ pageCount: 5, places: [mark('C', 3, 600), mark('B', 3, 100), mark('E', 4, 700), mark('D', 4, 400), mark('F', 4, 750)] });
    expect(map.letters.map((l) => [l.label, l.at])).toEqual([['B', 2.75], ['C', 3.25], ['D', 4 - 1 / 3], ['E', 4], ['F', 4 + 1 / 3]]);
    // Each is nearer to its own page than to any other.
    for (const l of map.letters) expect(Math.abs(l.at - l.page)).toBeLessThan(0.5);
  });
  it('keeps them on the track at the first and the last page', () => {
    const map = pieceMap({ pageCount: 3, places: [mark('A', 1, 100), mark('B', 1, 500), mark('C', 3, 100), mark('D', 3, 500)] });
    expect(map.letters.map((l) => [l.label, l.at])).toEqual([['A', 1], ['B', 1.25], ['C', 2.75], ['D', 3]]);
  });
  it('has the pages with a flag that is not ticked off, each once', () => {
    expect(pieceMap({ pageCount: 24, flags: [flag(7), flag(3), flag(7), flag(9, 5)] }).flags).toEqual([3, 7]);
  });
  it('has the bookmarked pages, each once', () => {
    expect(pieceMap({ pageCount: 24, bookmarks: [bookmark(12), bookmark(4, 'Trio'), bookmark(12, 'Again')] }).bookmarks).toEqual([4, 12]);
  });
  it('joins cut pages that follow one another into one stretch', () => {
    expect(pieceMap({ pageCount: 24, cutPages: [9, 3, 4, 5, 24, 11] }).cuts).toEqual([{ from: 3, to: 5 }, { from: 9, to: 9 }, { from: 11, to: 11 }, { from: 24, to: 24 }]);
  });
  it('leaves out what is marked on a page the score no longer has', () => {
    const map = pieceMap({ pageCount: 4, places: [mark('A', 2), mark('B', 9)], flags: [flag(5)], bookmarks: [bookmark(0)], cutPages: [3, 7] });
    expect(map.letters.map((l) => l.label)).toEqual(['A']);
    expect(map).toMatchObject({ flags: [], bookmarks: [], cuts: [{ from: 3, to: 3 }] });
  });
  it('is empty for a score with nothing marked', () => {
    expect(pieceMap({ pageCount: 24 })).toMatchObject({ count: 24, letters: [], flags: [], bookmarks: [], cuts: [] });
  });
});

describe('what the bubble says about a page', () => {
  const score = {
    pageCount: 24,
    places: [mark('C', 12, 100), mark('97', 12, 110), mark('113', 12, 600), mark('D', 14, 100), mark('E', 14, 500), mark('Coda', 20), mark('130', 13), mark('1', 16), mark('9', 16, 300), mark('5', 16, 200)],
    flags: [flag(12), flag(12), flag(13), flag(12, 99), flag(14, 99)],
    bookmarks: [bookmark(16, 'Trio'), bookmark(18), bookmark(1, 'Page 1')],
    cutPages: [17, 18],
  };
  const says = (page: number) => wordsAt(score, page).join(' · ');

  it('names the letter and the bars that are marked on it, as going to a bar or letter does', () => {
    expect(says(12)).toBe('letter C · bars 97 to 113 · 2 flags');
    expect(says(20)).toBe('Coda');
  });
  it('names all the letters on a page', () => expect(says(14)).toBe('letters D, E'));
  it('counts only the flags that are not ticked off', () => {
    expect(says(13)).toBe('after letter C · bar 130 · 1 flag');
    expect(wordsAt({ pageCount: 3, flags: [flag(2, 5)] }, 2)).toEqual([]);
  });
  it('says which letter a page comes after, where it has none of its own', () => {
    expect(says(15)).toBe('after letter E');
    expect(says(24)).toBe('after Coda');
  });
  it('has nothing to say before the first letter', () => expect(says(5)).toBe(''));
  it('gives a bookmark by its name, and forgets the letters of what came before it', () => {
    expect(says(16)).toBe('Trio · bars 1 to 9');
    expect(says(19)).toBe('');
  });
  it('calls a bookmark that was given no name of its own a bookmark', () => {
    expect(says(1)).toBe('bookmark');
    expect(says(18)).toBe('bookmark · cut');
  });
  it('says that a page is cut', () => expect(says(17)).toBe('cut'));
  it('names a single bar, and the first of bars that start again on the page', () => {
    expect(wordsAt({ pageCount: 3, places: [mark('40', 2)] }, 2)).toEqual(['bar 40']);
    expect(wordsAt({ pageCount: 3, places: [mark('90', 2, 100), mark('1', 2, 500)] }, 2)).toEqual(['bar 90']);
  });
});

describe('which letters show', () => {
  /** Letters of one width on every page of a score, on a slider this wide. */
  const onEveryPage = (count: number, slider: number, width: number) => Array.from({ length: count }, (_, i) => ({ at: xOfPage(i + 1, count, slider), width }));
  /** Where each label that shows begins and ends. */
  const boxes = (labels: { at: number; width: number }[], track: number, gap?: number) =>
    labelsShown(labels, track, gap).flatMap((shown, i) => (shown ? [{ i, left: labelLeft(labels[i].at, labels[i].width, track), right: labelLeft(labels[i].at, labels[i].width, track) + labels[i].width }] : []));

  it('is all of them while there is room', () => {
    expect(labelsShown(onEveryPage(5, 400, 24), 400)).toEqual([true, true, true, true, true]);
  });
  it('is every other one when two would touch, starting from the first', () => {
    // 24 pages on a slider of 496 pixels are 20.5 pixels apart, and a letter takes 24.
    expect(labelsShown(onEveryPage(24, 496, 24), 496)).toEqual(Array.from({ length: 24 }, (_, i) => i % 2 === 0));
  });
  it('is as many as fit on a short slider', () => {
    const shown = labelsShown(onEveryPage(24, 118, 24), 118);
    expect(shown.filter(Boolean).length).toBe(4);
    expect(shown[0]).toBe(true);
  });
  it.each([
    [24, 496, 24],
    [24, 118, 24],
    [24, 118, 31.5],
    [60, 700, 27],
    [200, 300, 24],
    [3, 60, 24],
  ])('never has two that overlap: %i letters on %i pixels, each %f wide', (count, slider, width) => {
    const shown = boxes(onEveryPage(count, slider, width), slider);
    expect(shown.length).toBeGreaterThan(0);
    shown.forEach((box, n) => {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(slider);
      if (n) expect(box.left - shown[n - 1].right).toBeGreaterThanOrEqual(LABEL_GAP);
    });
  });
  it('never has two that overlap when they differ in width and are unevenly spread', () => {
    const labels = [5, 12, 30, 31, 33, 80, 95, 96, 140, 141, 142, 143, 199].map((at, i) => ({ at, width: [24, 40, 24, 64, 24][i % 5] }));
    const shown = boxes(labels, 200, 4);
    expect(shown.map((b) => b.i)).toEqual([0, 5, 8, 12]);
    shown.forEach((box, n) => n && expect(box.left - shown[n - 1].right).toBeGreaterThanOrEqual(4));
  });
  it('keeps a wide name at the end of the track inside it', () => {
    expect(labelLeft(12, 40, 400)).toBe(0);
    expect(labelLeft(388, 40, 400)).toBe(360);
    expect(labelLeft(200, 40, 400)).toBe(180);
  });
  it('is none of them before their widths are known, and never one that is wider than the track', () => {
    expect(labelsShown([{ at: 12, width: 0 }, { at: 50, width: Number.NaN }], 400)).toEqual([false, false]);
    expect(labelsShown([{ at: 12, width: 24 }], 0)).toEqual([false]);
    expect(labelsShown([{ at: 12, width: 80 }, { at: 40, width: 24 }], 60)).toEqual([false, true]);
  });
  it('shows only the first of letters in the same place', () => {
    expect(labelsShown([{ at: 100, width: 24 }, { at: 100, width: 24 }, { at: 130, width: 24 }], 400)).toEqual([true, false, true]);
  });
});

describe('the page a drag is at', () => {
  const none = new Set<number>();

  it('is the nearest page, as on any slider', () => {
    // 24 pages on 484 pixels: 20 pixels from one page to the next.
    expect(pageAt(12, 484, 24, none)).toBe(1);
    expect(pageAt(21, 484, 24, none)).toBe(1);
    expect(pageAt(23, 484, 24, none)).toBe(2);
    expect(pageAt(472, 484, 24, none)).toBe(24);
    expect(pageAt(xOfPage(7, 24, 484) + 9, 484, 24, none)).toBe(7);
    expect(pageAt(xOfPage(7, 24, 484) + 11, 484, 24, none)).toBe(8);
  });
  it('stays on the track when the finger leaves it', () => {
    expect(pageAt(-300, 484, 24, new Set([2]))).toBe(1);
    expect(pageAt(9000, 484, 24, new Set([23]))).toBe(24);
  });
  it('is the page with a letter from a few pixels further off, on either side', () => {
    const letters = new Set([7]);
    const x = xOfPage(7, 24, 484);
    expect(pageAt(x + 10 + SNAP, 484, 24, letters)).toBe(7);
    expect(pageAt(x + 10 + SNAP + 1, 484, 24, letters)).toBe(8);
    expect(pageAt(x - 10 - SNAP, 484, 24, letters)).toBe(7);
    expect(pageAt(x - 10 - SNAP - 1, 484, 24, letters)).toBe(6);
  });
  it('meets a neighbour that has a letter too half way', () => {
    const letters = new Set([7, 8]);
    const x = xOfPage(7, 24, 484);
    expect(pageAt(x + 9, 484, 24, letters)).toBe(7);
    expect(pageAt(x + 11, 484, 24, letters)).toBe(8);
  });
  it('catches less where the pages are close together: never more than a quarter of the way to the next page', () => {
    // 100 pages on 420 pixels: 4 pixels apart, so a page with a letter reaches one pixel further.
    const letters = new Set([50]);
    const x = xOfPage(50, 100, 420);
    expect(pageAt(x + 3, 420, 100, letters)).toBe(50);
    expect(pageAt(x + 3.1, 420, 100, letters)).toBe(51);
    expect(pageAt(x + 2, 420, 100, none)).toBe(51);
  });
  it('catches nothing once the pages are less than two pixels apart', () => {
    const width = THUMB + 299 * 1.5;
    for (let x = 0; x <= width; x += 0.25) expect(pageAt(x, width, 300, new Set([40, 41, 100, 250]))).toBe(pageAt(x, width, 300, none));
  });
  it.each([
    [24, 496],
    [24, 118],
    [3, 496],
    [2, 60],
    [100, 420],
    [61, 146],
    [300, 624],
  ])('leaves every one of %i pages within reach on a slider of %i pixels, whichever pages have letters', (count, width) => {
    const pages = Array.from({ length: count }, (_, i) => i + 1);
    for (const letters of [none, new Set(pages), new Set(pages.filter((p) => p % 2)), new Set(pages.filter((p) => p % 3 === 0)), new Set([1, count]), new Set([2, 4, 5, 9])]) {
      const reached = new Set<number>();
      let last = 1;
      // A finger moves by whole pixels.
      for (let x = 0; x <= width; x++) {
        const page = pageAt(x, width, count, letters);
        // And it never goes backwards on the way.
        expect(page).toBeGreaterThanOrEqual(last);
        reached.add((last = page));
      }
      expect([...reached]).toEqual(pages);
    }
  });
  it('is the only page of a score that has one, and of a slider with no width yet', () => {
    expect(pageAt(50, 484, 1, none)).toBe(1);
    expect(pageAt(50, 0, 24, none)).toBe(1);
  });
});
