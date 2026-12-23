import { describe, expect, it, vi } from 'vitest';
import { checkItems } from '../../src/check';
import { bounds, hits, itemsInLasso, moveItem, rotateItem, scaleItem, stretchItem } from '../../src/geometry';
import { rebase } from '../../src/merge';
import { playingAfter } from '../../src/store/tempo';
import { clampTempo, DRAFT_ID, followMark, playingFrom, startingTempo, tapTempo, tempoLabel, tempoShape, TEMPO_SIZE, withDraft, withTempo, type PlayingTempo } from '../../src/tempo';
import { scaleMarks, scaleTempo, type Item, type TempoItem } from '../../src/types';

// Nothing to measure text with here. A tempo mark does not need it: its widths are its own.
vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });

const mark = (more: Partial<TempoItem> & { layer?: string } = {}): Item & TempoItem => ({ id: 't', type: 'tempo', x: 300, y: 100, bpm: 96, color: '#1f2023', ...more });
const stamp: Item = { id: 's', type: 'stamp', kind: 'downbow', x: 50, y: 50, size: 20, color: '#c8362b' };

describe('a tempo', () => {
  it('stays within what the metronome plays, in whole beats', () => {
    expect([10, 30, 96.4, 96.5, 240, 900].map(clampTempo)).toEqual([30, 30, 96, 97, 240, 240]);
  });
  it('starts as the score has it, or at 80', () => {
    expect(startingTempo({ tempo: 104 })).toBe(104);
    expect(startingTempo({})).toBe(80);
    expect(startingTempo(undefined)).toBe(80);
    expect(startingTempo({ tempo: 999 })).toBe(240);
  });
  it('is written as a quarter note and a number', () => expect(tempoLabel(96)).toBe('♩ = 96'));
});

describe('tap tempo', () => {
  const tap = (times: number[]) => times.reduce<{ taps: number[]; bpm: number | null }>((so, t) => tapTempo(so.taps, t), { taps: [], bpm: null });
  it('gives nothing for one tap', () => expect(tap([1000])).toEqual({ taps: [1000], bpm: null }));
  it('gives the tempo of even taps', () => {
    expect(tap([0, 500]).bpm).toBe(120);
    expect(tap([0, 1000, 2000, 3000]).bpm).toBe(60);
    expect(tap([0, 625, 1250]).bpm).toBe(96);
  });
  it('evens out uneven taps', () => expect(tap([0, 480, 1010, 1500]).bpm).toBe(120));
  it('counts the last five taps only', () => {
    // Four slow taps and then four fast ones: the slow ones no longer count at the end.
    const { taps, bpm } = tap([0, 1000, 2000, 3000, 3500, 4000, 4500, 5000]);
    expect(taps).toEqual([3000, 3500, 4000, 4500, 5000]);
    expect(bpm).toBe(120);
  });
  it('starts afresh after a pause', () => {
    expect(tap([0, 500, 1000, 3500])).toEqual({ taps: [3500], bpm: null });
    expect(tap([0, 500, 1000, 3499]).bpm).not.toBeNull();
  });
  it('stays within what the metronome plays', () => {
    expect(tap([0, 100]).bpm).toBe(240);
    expect(tap([0, 2400]).bpm).toBe(30);
  });
  it('leaves the taps it was given alone', () => {
    const taps = [0, 500];
    tapTempo(taps, 1000);
    expect(taps).toEqual([0, 500]);
  });
});

describe('the shape of a tempo mark', () => {
  const shape = tempoShape(mark());
  it('has its middle where the mark is', () => {
    expect((shape.box.x0 + shape.box.x1) / 2).toBeCloseTo(300);
    expect((shape.box.y0 + shape.box.y1) / 2).toBeCloseTo(100);
  });
  it('keeps the note and the number inside its box, the note before the number', () => {
    const xs = [...shape.head, ...shape.stem].filter((_, i) => i % 2 === 0);
    const ys = [...shape.head, ...shape.stem].filter((_, i) => i % 2 === 1);
    expect(Math.min(...xs)).toBeGreaterThan(shape.box.x0);
    expect(Math.max(...xs)).toBeLessThan(shape.textX);
    expect(shape.textX + shape.textWidth).toBeLessThan(shape.box.x1);
    expect(Math.min(...ys)).toBeGreaterThan(shape.box.y0);
    expect(Math.max(...ys, shape.baseline)).toBeLessThan(shape.box.y1);
    expect(shape.text).toBe('= 96');
  });
  it('is large enough to tap, and wider for a longer number', () => {
    expect(shape.size).toBe(TEMPO_SIZE);
    expect(shape.box.y1 - shape.box.y0).toBeGreaterThan(20);
    expect(shape.box.x1 - shape.box.x0).toBeGreaterThan(44);
    const wide = tempoShape(mark({ bpm: 132 }));
    expect(wide.box.x1 - wide.box.x0).toBeGreaterThan(shape.box.x1 - shape.box.x0);
  });
  it('grows from its middle', () => {
    const big = tempoShape(mark({ scale: 2 }));
    expect(big.size).toBe(TEMPO_SIZE * 2);
    expect(big.box.x1 - big.box.x0).toBeCloseTo(2 * (shape.box.x1 - shape.box.x0));
    expect((big.box.y0 + big.box.y1) / 2).toBeCloseTo(100);
  });
});

describe('a tempo mark among the markings', () => {
  it('is tapped, circled and erased by its box', () => {
    const { x0, y0, x1, y1 } = tempoShape(mark()).box;
    expect(bounds(mark())).toEqual({ x0, y0, x1, y1 });
    expect(hits(mark(), x0 + 1, y1 - 1, 0)).toBe(true);
    expect(hits(mark(), x0 - 5, 100, 2)).toBe(false);
    expect(itemsInLasso([mark(), stamp], [250, 80, 350, 80, 350, 120, 250, 120])).toEqual([mark()]);
  });
  it('moves, and turns with its page, keeping what it says', () => {
    expect(moveItem(mark(), 10, -5)).toEqual(mark({ x: 310, y: 95 }));
    expect(rotateItem(mark({ beats: 3 }), 90, 595, 842)).toMatchObject({ type: 'tempo', bpm: 96, beats: 3, x: 742, y: 300 });
  });
  it('grows when it is pulled larger, and when its page is replaced by a larger one', () => {
    const grown = scaleItem(mark(), 1.5, 300, 100) as TempoItem;
    expect(grown).toMatchObject({ x: 300, y: 100, scale: 1.5, bpm: 96 });
    expect((scaleItem(mark(), 2, 0, 0) as TempoItem)).toMatchObject({ x: 600, y: 200, scale: 2 });
    expect(stretchItem(mark({ scale: 1.5 }), 2, 2)).toMatchObject({ x: 600, y: 200, scale: 3, bpm: 96 });
  });
  it('is written at the usual size without a size at all', () => {
    expect(scaleTempo(mark({ scale: 2 }), 0.5)).toEqual(mark());
    expect(scaleTempo(mark(), 1)).toEqual(mark());
    expect(scaleTempo(mark(), 1.37)).toEqual(mark({ scale: 1.37 }));
    // No field an older version would read as a size, which would let its eraser find a mark it cannot draw.
    expect(mark()).not.toHaveProperty('size');
    expect(scaleTempo(mark(), 1.37)).not.toHaveProperty('size');
  });
  it('is shown at the marking size of its score, and saved back as it was', () => {
    const saved: Item[] = [mark(), mark({ id: 'u', scale: 0.777 }), stamp];
    const shown = scaleMarks(saved, 1.37);
    expect(shown[0]).toEqual(mark({ scale: 1.37 }));
    expect(shown[1]).toMatchObject({ scale: 1.064 });
    expect(scaleMarks(saved, 1)).toBe(saved);
    // Back from the screen it is rounded, which is no change: nothing is written.
    const back = scaleMarks(shown, 1 / 1.37);
    expect(rebase(saved, saved, back)).toBe(saved);
    // A real change of size is one.
    expect(rebase(saved, saved, [mark({ scale: 1.2 }), saved[1], stamp])[0]).toEqual(mark({ scale: 1.2 }));
    expect(rebase(saved, saved, [mark({ bpm: 97 }), saved[1], stamp])[0]).toEqual(mark({ bpm: 97 }));
  });
});

describe('a tempo mark from outside', () => {
  it('is taken as it is', () => {
    const real = [mark(), mark({ id: 'u', beats: 3, scale: 1.4, layer: 'teacher' })];
    expect(checkItems(real)).toEqual({ items: real, newer: [], bad: 0 });
  });
  it.each<[string, unknown]>([
    ['no tempo', { ...mark(), bpm: undefined }],
    ['a tempo that is no number', { ...mark(), bpm: '96' }],
    ['a tempo of nothing', { ...mark(), bpm: 0 }],
    ['no place', { ...mark(), y: undefined }],
  ])('is left out with %s', (_, item) => expect(checkItems([item, stamp])).toEqual({ items: [stamp], newer: [], bad: 1 }));
  it('loses a bar or a size that makes no sense, and a colour that is none, and stays', () => {
    expect(checkItems([{ ...mark(), beats: 2.5, scale: -1, color: 'url(#x)' }]).items).toEqual([mark()]);
    expect(checkItems([{ ...mark(), beats: 'three', scale: null }]).items).toEqual([mark()]);
  });
});

describe('the mark the metronome plays from', () => {
  const playing: PlayingTempo = { scoreId: 'a', page: 2, id: 't', bpm: 96 };
  it('gives a tempo the metronome can play and a bar it can count', () => {
    expect(playingFrom('a', 2, mark())).toEqual(playing);
    expect(playingFrom('a', 2, mark({ bpm: 500, beats: 40 }))).toEqual({ ...playing, bpm: 240, beats: 12 });
    expect(playingFrom('a', 2, mark({ bpm: 12.2, beats: 3 }))).toEqual({ ...playing, bpm: 30, beats: 3 });
  });
  it('plays on while the mark is as it was, moved or recoloured', () => {
    expect(followMark(playing, [stamp, mark({ x: 1, color: '#c8362b' })])).toBe(playing);
  });
  it('takes a new tempo or bar from the mark', () => {
    expect(followMark(playing, [mark({ bpm: 120 })])).toEqual({ ...playing, bpm: 120 });
    expect(followMark(playing, [mark({ beats: 3 })])).toEqual({ ...playing, beats: 3 });
    expect(followMark({ ...playing, beats: 3 }, [mark()])).toEqual(playing);
  });
  it('stops when the mark is gone', () => {
    expect(followMark(playing, [stamp])).toBeNull();
    expect(followMark(playing, [])).toBeNull();
    expect(followMark(playing, [{ ...stamp, id: 't' }])).toBeNull();
  });

  const state = (items: Record<string, Item[]>, more: { locked?: boolean; tempoPlaying?: PlayingTempo | null } = {}) => ({ tempoPlaying: playing, locked: false, items, ...more });
  it('is kept in step with its page', () => {
    const page = [mark()];
    const before = state({ 'a:2': page });
    expect(playingAfter(before, before)).toBe(playing);
    expect(playingAfter(state({ 'a:2': page, 'a:3': [stamp] }), before)).toBe(playing);
    expect(playingAfter(state({ 'a:2': [mark({ bpm: 60 })] }), before)).toEqual({ ...playing, bpm: 60 });
    expect(playingAfter(state({ 'a:2': [] }), before)).toBeNull();
  });
  it('is looked up when it starts, in case it is gone already', () => {
    const idle = state({ 'a:2': [] }, { tempoPlaying: null });
    expect(playingAfter(state({ 'a:2': [] }), idle)).toBeNull();
  });
  it('plays on when its page is put away, and stops under the lock', () => {
    const before = state({ 'a:2': [mark()] });
    expect(playingAfter(state({}), before)).toBe(playing);
    expect(playingAfter(state({ 'a:2': [mark()] }, { locked: true }), before)).toBeNull();
    expect(playingAfter(state({}, { tempoPlaying: null }), before)).toBeNull();
  });
});

describe('a tempo mark while it is being set', () => {
  it('takes a tempo and a bar, and gives up its bar', () => {
    expect(withTempo(mark({ beats: 3 }), 120, 4)).toEqual(mark({ bpm: 120, beats: 4 }));
    expect(withTempo(mark({ beats: 3 }), 120)).toEqual(mark({ bpm: 120 }));
    expect(withTempo(mark({ beats: 3 }), 120, 0)).not.toHaveProperty('beats');
  });
  it('shows on the page as its card has it', () => {
    const items = [stamp, mark()];
    expect(withDraft(items, { id: 't', x: 0, y: 0, bpm: 60, beats: 3 }, '#000000', 1)).toEqual([stamp, mark({ bpm: 60, beats: 3 })]);
    // The mark stays where it is: the card does not move it.
    expect(items[1]).toEqual(mark());
  });
  it('shows a new one where it will be, in the colour in hand and at the score’s marking size', () => {
    expect(withDraft([stamp], { id: null, x: 10, y: 20, bpm: 80 }, '#c8362b', 1)).toEqual([stamp, { id: DRAFT_ID, type: 'tempo', x: 10, y: 20, bpm: 80, color: '#c8362b' }]);
    expect(withDraft([], { id: null, x: 10, y: 20, bpm: 80 }, '#c8362b', 1.5)[0]).toMatchObject({ scale: 1.5 });
  });
});
