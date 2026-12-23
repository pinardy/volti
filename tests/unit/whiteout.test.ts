import { describe, expect, it, vi } from 'vitest';
import { rotateItem, scaleItem } from '../../src/geometry';
import { rebase } from '../../src/merge';
import type { Item, StrokeItem } from '../../src/types';
import { bottomUp, isWhiteout, rubAt, topmostAt, type Rub } from '../../src/whiteout';

// Nothing to measure text with here, so its width is estimated.
vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });

const stroke = (id: string, tool: StrokeItem['tool'], points: number[], width = 2): StrokeItem => ({ id, type: 'stroke', tool, color: tool === 'whiteout' ? '#ffffff' : '#1f2023', width, points });
/** A strip of white-out along y = 100, 12 points wide, and a fingering written on its left half. */
const strip = stroke('strip', 'whiteout', [0, 100, 200, 100], 12);
const ink = stroke('ink', 'pen', [20, 96, 60, 104]);
const stamp: Item = { id: 'stamp', type: 'stamp', kind: 'downbow', x: 300, y: 300, size: 14, color: '#1f2023' };
const ids = (items: Item[]) => items.map((i) => i.id).join();

describe('where white-out lies', () => {
  it('is a stroke made with the white-out tool, and nothing else', () => {
    expect(isWhiteout(strip)).toBe(true);
    expect(isWhiteout(ink)).toBe(false);
    expect(isWhiteout(stroke('h', 'highlighter', [0, 0, 1, 1]))).toBe(false);
    expect(isWhiteout(stamp)).toBe(false);
  });

  it('is drawn first, whenever it was made, and the rest keep their order', () => {
    const later = stroke('later', 'whiteout', [0, 0, 5, 5]);
    expect(ids(bottomUp([ink, strip, stamp, later]))).toBe('strip,later,ink,stamp');
    expect(ids(bottomUp([strip, ink]))).toBe('strip,ink');
    expect(bottomUp([])).toEqual([]);
  });

  it('is found under what is written on it, though it was painted later', () => {
    const page = [ink, strip];
    expect(topmostAt(page, 40, 100, 3)?.id).toBe('ink');
    expect(topmostAt(page, 150, 100, 3)?.id).toBe('strip');
    expect(topmostAt(page, 150, 130, 3)).toBeUndefined();
  });

  it('is passed over by whoever does not want it', () => {
    expect(topmostAt([strip], 150, 100, 3, (item) => !isWhiteout(item))).toBeUndefined();
    expect(topmostAt([strip, ink], 40, 100, 3, isWhiteout)?.id).toBe('strip');
  });
});

describe('the eraser on white-out', () => {
  let made = 0;
  const newId = () => `piece${++made}`;
  const rub = (items: Item[], part = false): Rub => ({ from: items, working: items, part, wrote: false });

  it('removes white-out it touches, whole', () => {
    const r = rub([strip, stamp]);
    expect(rubAt(r, 150, 100, 4, newId)).toBe(true);
    expect(ids(r.working)).toBe('stamp');
    expect(r.wrote).toBe(false);
  });

  it('cuts a piece out of it when erasing part of a line, and what is left is still white-out', () => {
    const r = rub([strip], true);
    expect(rubAt(r, 100, 100, 4, newId)).toBe(true);
    expect(r.working).toHaveLength(2);
    expect(r.working.every(isWhiteout)).toBe(true);
    expect(r.working.every((piece) => piece.type === 'stroke' && piece.width === 12)).toBe(true);
  });

  it('takes what is written and leaves the white-out under it', () => {
    const r = rub([strip, ink]);
    expect(rubAt(r, 40, 100, 4, newId)).toBe(true);
    expect(ids(r.working)).toBe('strip');
    // The rest of the same rub goes on over bare white-out, which stays.
    expect(rubAt(r, 150, 100, 4, newId)).toBe(false);
    expect(r.working).toEqual([strip]);
  });

  it('puts white-out back once the same rub reaches something written', () => {
    const r = rub([strip, ink], true);
    expect(rubAt(r, 150, 100, 4, newId)).toBe(true);
    expect(r.working.filter(isWhiteout)).toHaveLength(2);
    expect(rubAt(r, 40, 100, 4, newId)).toBe(true);
    expect(r.working.filter(isWhiteout)).toEqual([strip]);
    expect(r.working.some((i) => i.id === 'ink')).toBe(false);
  });

  it('removes the white-out with a second rub', () => {
    const first = rub([strip, ink]);
    rubAt(first, 40, 100, 4, newId);
    const second = rub(first.working);
    expect(rubAt(second, 40, 100, 4, newId)).toBe(true);
    expect(second.working).toEqual([]);
  });

  it('changes nothing where it touches nothing', () => {
    const r = rub([strip, ink]);
    expect(rubAt(r, 400, 400, 4, newId)).toBe(false);
    expect(r.working).toBe(r.from);
  });
});

describe('white-out as a marking', () => {
  it('turns with its page and grows with a selection, and stays white-out', () => {
    const turned = rotateItem(strip, 90, 600, 800);
    expect(turned).toMatchObject({ tool: 'whiteout', points: [700, 0, 700, 200] });
    expect(scaleItem(strip, 2, 0, 0)).toMatchObject({ tool: 'whiteout', width: 24, points: [0, 200, 400, 200] });
  });

  it('is merged with what another window did, like any marking', () => {
    const elsewhere = [ink, stamp];
    expect(ids(rebase(elsewhere, [ink], [ink, strip]))).toBe('ink,stamp,strip');
    expect(ids(rebase([ink, strip, stamp], [ink, strip], [ink]))).toBe('ink,stamp');
  });
});
