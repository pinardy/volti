import { describe, expect, it } from 'vitest';
import { bounds, unionBounds } from '../../src/geometry';
import { FULL, MAX_OWN_STAMPS, MAX_STAMP_LETTERS, MAX_STAMP_MARKINGS, MAX_STAMP_POINTS, MAX_STAMP_SPAN, REFUSALS, canBeStamped, isFaint, isOwnKind, leftOutNames, makeStamp, ownKind, ownStamp, ownStampScale, placeStamp, savedText, stampName, stampPreview, withoutLostStamps, type Made } from '../../src/ownStamps';
import { HIGHLIGHT_COLORS, INK_COLORS, PAPER_WHITE } from '../../src/tools';
import type { CustomStamp, Item } from '../../src/types';

const BLACK = INK_COLORS[0];
const RED = INK_COLORS[1];
const pen = (id: string, points: number[], more: Partial<Item> = {}): Item => ({ id, type: 'stroke', tool: 'pen', color: BLACK, width: 2, points, ...more }) as Item;
const highlight = (id: string, points: number[]): Item => ({ id, type: 'stroke', tool: 'highlighter', color: HIGHLIGHT_COLORS[0], width: 13, points });
const whiteout: Item = { id: 'w', type: 'stroke', tool: 'whiteout', color: PAPER_WHITE, width: 11, points: [0, 0, 50, 0] };
const text = (id: string, value: string, x = 100, y = 100): Item => ({ id, type: 'text', x, y, text: value, size: 14, color: RED });
const bow = (id: string, x: number, y: number, size = 18): Item => ({ id, type: 'stamp', kind: 'downbow', x, y, size, color: BLACK });
const note: Item = { id: 'n', type: 'note', x: 10, y: 10, size: 18, text: 'Watch' };
const cut: Item = { id: 'c', type: 'cut', x: 0, y: 0, w: 100, h: 40 };
const carry: Item = { id: 'k', type: 'carry', x: 0, y: 0, w: 100, h: 40 };
const picture: Item = { id: 'i', type: 'image', x: 0, y: 0, w: 100, h: 40, src: 'data:image/png;base64,AAAA' };

/** Ids a, b, c and so on, in the order they are asked for. */
const ids = () => {
  let n = 0;
  return () => String.fromCharCode(97 + n++);
};
const made = (result: Made) => {
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result.items;
};
const stampOf = (items: Item[], id = 's'): CustomStamp => ({ id, name: 'Mine', items });

describe('what a stamp of your own can hold', () => {
  it('is lines, highlighting, shapes, text and built-in stamps', () => {
    for (const item of [pen('a', [0, 0, 5, 5]), pen('b', [0, 0, 5, 5], { straight: true }), highlight('h', [0, 0, 5, 5]), text('t', 'vib.'), bow('s', 0, 0)]) expect(canBeStamped(item), item.id).toBe(true);
  });
  it('is not notes, cuts, bars brought forward, white-out or pictures', () => {
    for (const item of [note, cut, carry, whiteout, picture]) expect(canBeStamped(item), item.id).toBe(false);
  });
  it('names what was left out, each kind once', () => {
    expect(leftOutNames([pen('a', [0, 0, 5, 5])])).toBe('');
    expect(leftOutNames([note, { ...note, id: 'n2' }])).toBe('notes');
    expect(leftOutNames([whiteout, pen('a', [0, 0, 5, 5]), note])).toBe('notes and white-out');
    expect(leftOutNames([{ id: 't', type: 'tempo', x: 0, y: 0, bpm: 96, color: '#111111' }, pen('a', [0, 0, 5, 5])])).toBe('tempo marks');
    expect(leftOutNames([picture, carry, cut, note, whiteout])).toBe('notes, cuts, bars brought forward, white-out and pasted pictures');
    expect(leftOutNames([{ id: 'x', type: 'hologram' } as unknown as Item])).toBe('other markings');
  });
  it('says so in the message once the stamp is saved', () => {
    expect(savedText([pen('a', [0, 0, 5, 5])])).toBe('Saved to your stamps.');
    expect(savedText([pen('a', [0, 0, 5, 5]), note, cut])).toBe('Saved to your stamps, without the notes and cuts: a stamp cannot hold those.');
  });
});

describe('making a stamp from what is selected', () => {
  it('keeps the shapes around the middle of their box, with their colours and widths', () => {
    const items = made(makeStamp([pen('p', [100, 200, 140, 200, 140, 220], { color: RED, width: 3.4, opacity: 0.6 }), text('t', 'vib.', 100, 230)], 1, ids()));
    const box = unionBounds(items)!;
    expect(box.x0 + box.x1).toBeCloseTo(0, 1);
    expect(box.y0 + box.y1).toBeCloseTo(0, 1);
    expect(items[0]).toMatchObject({ id: 'a', type: 'stroke', tool: 'pen', color: RED, width: 3.4, opacity: 0.6 });
    expect(items[1]).toMatchObject({ id: 'b', type: 'text', text: 'vib.', size: 14, color: RED });
    // The line is still 40 wide and 20 tall, and the text is still where it was beside it.
    const [line, words] = items as [Extract<Item, { type: 'stroke' }>, Extract<Item, { type: 'text' }>];
    expect(line.points[2] - line.points[0]).toBeCloseTo(40);
    expect(line.points[5] - line.points[1]).toBeCloseTo(20);
    expect(words.x - line.points[0]).toBeCloseTo(0);
    expect(words.y - line.points[1]).toBeCloseTo(30);
  });
  it('gives the copies ids of their own and no layer, and leaves the selection as it was', () => {
    const drawn = pen('p', [10, 10, 30, 30], { layer: 'teacher' });
    const before = structuredClone(drawn);
    const [copy] = made(makeStamp([drawn], 1, ids()));
    expect(copy.id).toBe('a');
    expect('layer' in copy).toBe(false);
    expect(drawn).toEqual(before);
  });
  it('keeps the pressure of a stylus line', () => {
    const [copy] = made(makeStamp([pen('p', [0, 0, 10, 0, 20, 0], { pressure: [0.2, 0.9, 0.4] })], 1, ids()));
    expect(copy).toMatchObject({ pressure: [0.2, 0.9, 0.4] });
  });
  it('saves it as it would be at the medium stamp size on a score at 100%', () => {
    // Drawn 60 wide with large stamps in hand, on a score whose markings are one and a half times as big.
    const k = ownStampScale(3) * 1.5;
    const [line, mark] = made(makeStamp([pen('p', [100, 100, 160, 100], { width: 2 }), bow('s', 130, 120, 39)], k, ids())) as [Extract<Item, { type: 'stroke' }>, Extract<Item, { type: 'stamp' }>];
    expect(line.points[2] - line.points[0]).toBeCloseTo(60 / k, 1);
    expect(line.width).toBeCloseTo(2 / k, 3);
    expect(mark.size).toBeCloseTo(39 / k, 3);
  });
  it('rounds to a hundredth of a point', () => {
    const [line] = made(makeStamp([pen('p', [0.123456, 0, 10.987654, 3.333333])], 1, ids())) as [Extract<Item, { type: 'stroke' }>];
    for (const n of line.points) expect(Math.abs(n * 100 - Math.round(n * 100))).toBeLessThan(1e-6);
  });
  it('leaves out what cannot be in a stamp, and takes the box of the rest', () => {
    const items = made(makeStamp([note, pen('p', [300, 300, 320, 300]), whiteout, cut, carry, picture], 1, ids()));
    expect(items.map((i) => i.type)).toEqual(['stroke']);
    expect((items[0] as Extract<Item, { type: 'stroke' }>).points).toEqual([-10, 0, 10, 0]);
  });
  it('refuses a selection with nothing that can be a stamp', () => {
    expect(makeStamp([], 1, ids())).toEqual({ refused: 'nothing' });
    expect(makeStamp([note, cut, carry, whiteout, picture], 1, ids())).toEqual({ refused: 'nothing' });
  });
  it('refuses a drawing wider or taller than the limit, as it is on the page', () => {
    const wide = (w: number) => makeStamp([pen('p', [0, 0, w - 2, 0])], 1, ids());
    expect('items' in wide(MAX_STAMP_SPAN)).toBe(true);
    expect(wide(MAX_STAMP_SPAN + 1)).toEqual({ refused: 'big' });
    expect(makeStamp([pen('p', [0, 0, 0, MAX_STAMP_SPAN + 10])], 1, ids())).toEqual({ refused: 'big' });
    // The size in hand does not change what counts as big.
    expect(makeStamp([pen('p', [0, 0, MAX_STAMP_SPAN + 10, 0])], 4, ids())).toEqual({ refused: 'big' });
  });
  it('refuses too many markings, points or letters', () => {
    const dots = (n: number) => Array.from({ length: n }, (_, i) => pen(`p${i}`, [i, 0, i, 5]));
    expect('items' in makeStamp(dots(MAX_STAMP_MARKINGS), 1, ids())).toBe(true);
    expect(makeStamp(dots(MAX_STAMP_MARKINGS + 1), 1, ids())).toEqual({ refused: 'much' });
    const long = (n: number) => pen('p', Array.from({ length: n * 2 }, (_, i) => (i % 2 ? Math.sin(i) * 20 : i / 20)));
    expect('items' in makeStamp([long(MAX_STAMP_POINTS)], 1, ids())).toBe(true);
    expect(makeStamp([long(MAX_STAMP_POINTS + 1)], 1, ids())).toEqual({ refused: 'much' });
    // Small enough that only the count of its letters is in the way.
    const words = (n: number): Item => ({ id: 't', type: 'text', x: 0, y: 0, text: 'a'.repeat(n), size: 2, color: RED });
    expect('items' in makeStamp([words(MAX_STAMP_LETTERS)], 1, ids())).toBe(true);
    expect(makeStamp([words(MAX_STAMP_LETTERS + 1)], 1, ids())).toEqual({ refused: 'much' });
  });
  it('has a message for every refusal and for a full tray', () => {
    for (const refusal of ['nothing', 'big', 'much'] as const) expect(REFUSALS[refusal]).toMatch(/stamp/);
    expect(FULL).toContain(String(MAX_OWN_STAMPS));
  });
});

describe('putting a stamp of your own down', () => {
  const stamp = stampOf(made(makeStamp([pen('p', [100, 200, 140, 200], { color: RED, width: 2 }), bow('s', 120, 210), text('t', 'vib.', 100, 230)], 1, ids())));

  it('centres its box on the tap', () => {
    const box = unionBounds(placeStamp(stamp, 300, 400, 1, ids()))!;
    expect((box.x0 + box.x1) / 2).toBeCloseTo(300, 1);
    expect((box.y0 + box.y1) / 2).toBeCloseTo(400, 1);
  });
  it('makes ordinary markings with ids of their own, the same every time but for those', () => {
    const first = placeStamp(stamp, 300, 400, 1, ids());
    expect(first.map((i) => i.type)).toEqual(['stroke', 'stamp', 'text']);
    expect(first.map((i) => i.id)).toEqual(['a', 'b', 'c']);
    expect(first[0]).toMatchObject({ tool: 'pen', color: RED, width: 2 });
    const again = placeStamp(stamp, 300, 400, 1, () => 'x');
    expect(again.map((i) => ({ ...i, id: '' }))).toEqual(first.map((i) => ({ ...i, id: '' })));
    // The stamp itself is not touched.
    expect(stamp.items.map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });
  it('grows everything together with the stamp size and the marking size', () => {
    const k = ownStampScale(4) * 1.5;
    const [line, mark, words] = placeStamp(stamp, 300, 400, k, ids()) as [Extract<Item, { type: 'stroke' }>, Extract<Item, { type: 'stamp' }>, Extract<Item, { type: 'text' }>];
    expect(line.points[2] - line.points[0]).toBeCloseTo(40 * k, 1);
    expect(line.width).toBeCloseTo(2 * k, 3);
    expect(mark.size).toBeCloseTo(18 * k, 3);
    expect(words.size).toBeCloseTo(14 * k, 3);
    const box = unionBounds([line, mark, words])!;
    expect((box.x0 + box.x1) / 2).toBeCloseTo(300, 0);
  });
  it('gives back what was drawn when it goes down with the settings it was saved with', () => {
    const drawn = [pen('p', [100, 200, 140, 200, 150, 230], { width: 3 }), bow('s', 120, 210, 27)];
    const k = ownStampScale(1) * 0.8;
    const saved = stampOf(made(makeStamp(drawn, k, ids())));
    const box = unionBounds(drawn)!;
    const [line, mark] = placeStamp(saved, (box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, k, ids()) as [Extract<Item, { type: 'stroke' }>, Extract<Item, { type: 'stamp' }>];
    (drawn[0] as Extract<Item, { type: 'stroke' }>).points.forEach((n, i) => expect(line.points[i]).toBeCloseTo(n, 1));
    expect(line.width).toBeCloseTo(3, 2);
    expect(mark).toMatchObject({ kind: 'downbow', color: BLACK });
    expect(mark.x).toBeCloseTo(120, 1);
    expect(mark.size).toBeCloseTo(27, 2);
  });
  it('medium is the size it was saved at, and the other sizes follow the built-in stamps', () => {
    expect(ownStampScale(2)).toBe(1);
    expect(ownStampScale(0)).toBeCloseTo(10 / 18);
    expect(ownStampScale(4)).toBe(2);
    expect(ownStampScale(9)).toBe(1);
  });
  it('puts a stamp from an earlier version down whole, also with a picture in it', () => {
    const placed = placeStamp(stampOf([{ ...picture, x: -50, y: -20 }, pen('p', [0, 0, 5, 5])]), 100, 100, 2, ids());
    expect(placed.map((i) => i.type)).toEqual(['image', 'stroke']);
    expect(placed[0]).toMatchObject({ id: 'a', x: 0, y: 60, w: 200, h: 80, src: picture.src });
  });
});

describe('the name of a new stamp', () => {
  it('is what it says, when it has words', () => {
    expect(stampName([pen('p', [0, 0, 5, 5]), text('t', ' vib. \nsecond line')], [])).toBe('vib.');
    expect(stampName([text('t', 'a very long reminder to watch the conductor')], [])).toBe('a very long reminder…');
  });
  it('is a number otherwise, the first that is free', () => {
    expect(stampName([pen('p', [0, 0, 5, 5])], [])).toBe('Your stamp 1');
    expect(stampName([pen('p', [0, 0, 5, 5])], ['Your stamp 1', 'Your stamp 3'])).toBe('Your stamp 2');
  });
  it('is not the name of another stamp', () => {
    expect(stampName([text('t', 'vib.')], ['vib.'])).toBe('vib. 2');
    expect(stampName([text('t', 'vib.')], ['vib.', 'vib. 2'])).toBe('vib. 3');
  });
});

describe('stamps of your own that are no longer there', () => {
  const stamps = [stampOf([pen('p', [0, 0, 5, 5])], 'one')];
  it('are told from built-in ones by their kind', () => {
    expect(ownKind('one')).toBe('custom:one');
    expect(isOwnKind('custom:one')).toBe(true);
    expect(isOwnKind('downbow')).toBe(false);
    expect(ownStamp(stamps, 'custom:one')).toBe(stamps[0]);
    expect(ownStamp(stamps, 'custom:two')).toBeUndefined();
    expect(ownStamp(stamps, 'one')).toBeUndefined();
  });
  it('changes nothing while every stamp is there', () => {
    expect(withoutLostStamps(stamps, 'custom:one', ['accent', 'custom:one'], 'accent')).toBeNull();
    expect(withoutLostStamps([], 'breath', ['accent', 'breath'], 'accent')).toBeNull();
  });
  it('takes a removed stamp out of the recent ones and out of hand', () => {
    expect(withoutLostStamps([], 'custom:one', ['breath', 'custom:one', 'sharp'], 'accent')).toEqual({ stampKind: 'breath', recentStamps: ['breath', 'sharp'] });
    expect(withoutLostStamps(stamps, 'sharp', ['custom:two', 'sharp'], 'accent')).toEqual({ stampKind: 'sharp', recentStamps: ['sharp'] });
    expect(withoutLostStamps([], 'custom:one', ['custom:one'], 'accent')).toEqual({ stampKind: 'accent', recentStamps: [] });
  });
});

describe('a stamp on its button', () => {
  it('shows all of it, with room around', () => {
    const items = [pen('p', [-40, -10, 40, 10]), text('t', 'vib.', -40, 30)];
    const { box, perPx } = stampPreview(stampOf(items), 34, 29);
    for (const item of items) {
      const b = bounds(item);
      expect(b.x0).toBeGreaterThan(box.x0);
      expect(b.x1).toBeLessThan(box.x1);
      expect(b.y0).toBeGreaterThan(box.y0);
      expect(b.y1).toBeLessThan(box.y1);
    }
    // It fits the button both ways.
    expect((box.x1 - box.x0) / perPx).toBeLessThanOrEqual(34.01);
    expect((box.y1 - box.y0) / perPx).toBeLessThanOrEqual(29.01);
  });
  it('draws a fine line of a large stamp at least a pixel wide, and leaves wide lines alone', () => {
    const fine = pen('p', [-140, 0, 140, 0], { width: 0.7, pressure: [0.5, 0.5] });
    const wide = pen('q', [-140, 20, 140, 20], { width: 30 });
    const { plain, perPx } = stampPreview(stampOf([fine, wide]), 34, 29);
    const [a, b] = plain as Extract<Item, { type: 'stroke' }>[];
    expect(a.width / perPx).toBeGreaterThanOrEqual(1);
    expect(a.pressure).toBeUndefined();
    expect(b).toBe(wide);
  });
  it('leaves a small stamp as it is', () => {
    const small = pen('p', [-8, 0, 8, 0], { width: 2, pressure: [0.3, 0.8] });
    expect(stampPreview(stampOf([small]), 34, 29).plain).toEqual([small]);
  });
  it('tells what is too pale to see on the button', () => {
    for (const color of INK_COLORS) expect(isFaint(color), color).toBe(false);
    expect(isFaint('#ffffff')).toBe(true);
    expect(isFaint('#fff')).toBe(true);
    expect(isFaint(HIGHLIGHT_COLORS[0])).toBe(true);
    expect(isFaint('#f4f0e6')).toBe(true);
    expect(isFaint('#000000')).toBe(false);
    expect(isFaint('currentColor')).toBe(false);
  });
  it('sets pale things apart for a dark edge, with highlighting under the rest', () => {
    const white = pen('w', [0, 0, 10, 0], { color: '#ffffff' });
    const black = pen('b', [0, 5, 10, 5]);
    const yellow = highlight('h', [0, 10, 10, 10]);
    const { faint, plain } = stampPreview(stampOf([black, white, yellow]), 34, 29);
    expect(faint.map((i) => i.id)).toEqual(['h', 'w']);
    expect(plain.map((i) => i.id)).toEqual(['b']);
  });
  it('shows a stamp from an earlier version with all that is in it', () => {
    const { plain, box } = stampPreview(stampOf([{ ...picture, x: -50, y: -20 }, pen('p', [0, 0, 5, 5])]), 34, 29);
    expect(plain.map((i) => i.type)).toEqual(['image', 'stroke']);
    expect(box.x0).toBeLessThan(-50);
  });
  it('has something to show for a stamp with nothing in it', () => {
    const { box, faint, plain } = stampPreview(stampOf([]), 34, 29);
    expect(box.x1 - box.x0).toBeGreaterThan(0);
    expect([...faint, ...plain]).toEqual([]);
  });
});
