import { expect, it } from 'vitest';
import { carriesOn } from '../../src/carry';
import type { Item } from '../../src/types';

const box = (x: number, y: number, w = 100, h = 40, layer?: string): Item => ({ id: `${x},${y}`, type: 'carry', x, y, w, h, ...(layer ? { layer } : {}) });
const order = (items: Item[], hidden: string[] = []) => carriesOn(items, new Set(hidden)).map((b) => [b.x, b.y]);

it('puts bars brought forward in the order they are read', () => {
  expect(order([box(40, 700), box(300, 600), box(40, 602)])).toEqual([[40, 602], [300, 600], [40, 700]]);
});
it('takes boxes on one line of music from left to right, though not drawn quite level', () => {
  expect(order([box(300, 600), box(40, 615)])).toEqual([[40, 615], [300, 600]]);
  expect(order([box(300, 600), box(40, 625)])).toEqual([[300, 600], [40, 625]]);
});
it('leaves out other markings, and boxes on a layer that is hidden', () => {
  const note: Item = { id: 'n', type: 'note', x: 5, y: 5, size: 18, text: '' };
  expect(order([note, box(40, 600), box(40, 700, 100, 40, 'teacher')])).toEqual([[40, 600], [40, 700]]);
  expect(order([note, box(40, 600), box(40, 700, 100, 40, 'teacher')], ['teacher'])).toEqual([[40, 600]]);
  // A marking without a layer is on the first one.
  expect(order([box(40, 600)], ['mine'])).toEqual([]);
  expect(carriesOn(undefined, new Set())).toEqual([]);
});
