import { describe, expect, it } from 'vitest';
import { checkItems, checkList, checkBookmark, checkLink, checkPlace, checkScore, leftOut } from '../../src/check';
import type { Item } from '../../src/types';

/** One of each marking, as past versions wrote them: the older ones have no layer, opacity or pressure. */
const real: Item[] = [
  { id: 'a', type: 'stroke', tool: 'pen', color: '#1f2023', width: 1.6, points: [1, 2] },
  { id: 'b', type: 'stroke', tool: 'pen', color: '#1f2023', width: 1.6, points: [1, 2, 3, 4], pressure: [0.2, 0.9], layer: 'mine' },
  { id: 'c', type: 'stroke', tool: 'highlighter', color: '#ffd60a', width: 12, points: [1, 2, 3, 4], straight: true, opacity: 0.4 },
  { id: 'd', type: 'text', x: 1, y: 2, text: 'due\ntre', size: 14, color: '#C8362B' },
  { id: 'e', type: 'stamp', kind: 'downbow', x: -1, y: 2, size: 14, color: '#c8362b' },
  { id: 'f', type: 'image', x: 1, y: 2, w: 3, h: 4, src: 'data:image/png;base64,AA' },
  { id: 'g', type: 'note', x: 1, y: 2, size: 18, text: '' },
  { id: 'h', type: 'cut', x: 1, y: 2, w: 3, h: 4 },
  { id: 'i', type: 'carry', x: 1, y: 2, w: 3, h: 4, layer: 'teacher' },
  { id: 'j', type: 'stroke', tool: 'whiteout', color: '#ffffff', width: 11, points: [1, 2, 3, 4], straight: true, layer: 'mine' },
];
const [stroke, , , text, stamp, image, note, cut] = real;

describe('markings from outside', () => {
  it('takes every real marking just as it is', () => expect(checkItems(real)).toEqual({ items: real, newer: [], bad: 0 }));

  it.each<[string, unknown]>([
    ['nothing', null],
    ['a word', 'stroke'],
    ['no type', { id: 'x', x: 1, y: 1 }],
    ['a stroke without points', { ...stroke, points: undefined }],
    ['a stroke with no points in it', { ...stroke, points: [] }],
    ['half a point', { ...stroke, points: [1, 2, 3] }],
    ['a point that is no number', { ...stroke, points: [1, null] }],
    ['a point at infinity', { ...stroke, points: [1, Infinity] }],
    ['a point far off any page', { ...stroke, points: [1, 1e300] }],
    ['a stroke with no width', { ...stroke, width: undefined }],
    ['a stroke with no tool', { ...stroke, tool: undefined }],
    ['text that is no text', { ...text, text: 5 }],
    ['text without a size', { ...text, size: NaN }],
    ['a stamp nowhere', { ...stamp, x: undefined }],
    ['a stamp of no kind', { ...stamp, kind: null }],
    ['a picture on the web', { ...image, src: 'https://example.com/a.png' }],
    ['a note without text', { ...note, text: undefined }],
    ['a cut without a height', { ...cut, h: '4' }],
  ])('leaves out %s', (_, item) => expect(checkItems([item, stamp])).toEqual({ items: [stamp], newer: [], bad: 1 }));

  it('tells kinds from a newer version apart, and hands them back as they came', () => {
    const newer = [{ id: 'x', type: 'hologram', depth: 3 }, { ...stroke, tool: 'brush' }, { type: 'toString' }];
    expect(checkItems([...newer, stamp])).toEqual({ items: [stamp], newer, bad: 0 });
  });

  it('keeps extra fields, and drops optional ones that make no sense', () => {
    expect(checkItems([{ ...stroke, hold: true, opacity: 'half', layer: 7, pressure: [null] }]).items).toEqual([{ ...stroke, hold: true }]);
    const [plain] = checkItems([{ ...stroke, id: undefined, color: 'url(#x)' }]).items;
    expect(plain).toMatchObject({ color: '#1f2023', id: expect.stringMatching(/./) });
    expect(checkItems([{ ...stroke, tool: 'whiteout', color: undefined }]).items[0]).toMatchObject({ tool: 'whiteout', color: '#ffffff' });
  });

  it('copes with a page that is no list', () => {
    expect(checkItems(undefined)).toEqual({ items: [], newer: [], bad: 0 });
    expect(checkItems('x')).toEqual({ items: [], newer: [], bad: 1 });
  });

  it('checks bookmarks, links and places', () => {
    expect(checkList([{ id: 'a', page: 2, title: 'Trio' }, { id: 'b', page: 9, title: 'Off the end' }, { page: 1 }], checkBookmark(4))).toEqual({ good: [{ id: 'a', page: 2, title: 'Trio' }], bad: 2 });
    const from = { page: 1, x: 1, y: 1 };
    expect(checkList([{ id: 'a', label: '', from, to: from }, { id: 'b', label: '', from }], checkLink(4)).bad).toBe(1);
    expect(checkList([{ id: 'a', label: 'C', ...from }, { id: 'b', ...from }], checkPlace(4)).bad).toBe(1);
  });

  it('says how many were left out', () => {
    expect(leftOut(0, 0)).toBe('');
    expect(leftOut(1, 2)).toBe(' 1 marking was damaged and left out. 2 markings of a kind this version does not know were left out.');
  });
});

describe('scores from outside', () => {
  const plain = { id: 's', name: 'Suite', pageCount: 3, addedAt: 1.7e12, bytes: 9, lastPage: 2, bookmarks: [], links: [] };
  const crop = { top: 0.1, right: 0, bottom: 0.1, left: 0 };
  const full = { ...plain, places: [{ id: 'p', label: 'A', page: 1, x: 1, y: 1 }], flags: [{ id: 'f', page: 1, x: 1, y: 1, at: 1.7e12, text: 'late', done: 1.8e12 }], cutPages: [3], playOrder: [1, 2, 3, 2, 3], composer: 'Bach', tags: ['Solo'], openedAt: 1.7e12, crop, pageCrops: { 2: crop }, layers: [{ id: 'mine', name: 'Mine', visible: false }], activeLayer: 'mine', scrollSpeed: 0.5, tempo: 96, beats: 3, subdivision: 2, markScale: 0.8, rev: 0 };
  it.each([['the first version wrote', plain], ['this version writes', full], ['has its margins taken off', { ...plain, crop: null }]])('takes a score as %s', (_, score) => expect(checkScore(score)).toEqual(score));
  it.each([[null], [{ ...plain, id: '' }], [{ ...plain, pageCount: undefined }], [{ ...plain, pageCount: 0 }]])('refuses %o', (score) => expect(checkScore(score)).toBeNull());
  it('mends what can be mended', () => {
    expect(checkScore({ id: 's', pageCount: 3, lastPage: 99, tempo: 'fast', layers: 'x', bookmarks: [{ page: 1 }], cutPages: [1, 'x'], playOrder: [1, 2, 9, 'x', 2, 3] })).toMatchObject({ name: 'Untitled', lastPage: 1, layers: [], bookmarks: [], links: [], cutPages: [1], playOrder: [1, 2, 2, 3] });
    expect(checkScore({ id: 's', pageCount: 3, playOrder: 'backwards' })).toMatchObject({ playOrder: [] });
  });
});
