import { describe, expect, it } from 'vitest';
import { findPlace, nextLabel } from '../../src/places';
import type { Place } from '../../src/types';

let id = 0;
const mark = (label: string, page: number, y = 60): Place => ({ id: String(id++), label, page, x: 40, y });
const find = async (places: Place[], query: string, here = 1) => {
  const r = await findPlace(places, query, here, 24, async () => 800);
  return r && { page: r.page, y: r.spot?.y, hint: r.hint };
};
const bars = [mark('17', 2), mark('40', 3), mark('66', 4), mark('100', 5), mark('160', 8)];
const all = [mark('A', 2, 300), mark('C', 5, 500), mark('AA', 9), ...bars];

describe('going to a bar or letter', () => {
  it.each(['c', 'C', 'letter C'])('finds %s', async (q) => expect(await find(all, q)).toMatchObject({ page: 5, y: 500 }));
  it.each(['66', 'bar 66', 'b66', 'm. 66'])('finds %s', async (q) => expect(await find(all, q)).toMatchObject({ page: 4 }));
  it('counts on from the mark before', async () => expect(await find(all, '43')).toEqual({ page: 3, y: 60, hint: 'Count on 3 bars from bar 40.' }));
  it.each([['65', 3], ['9', 1], ['125', 6], ['150', 7], ['170', 8]])('works out bar %s to be on page %i', async (q, page) => expect(await find(all, q)).toMatchObject({ page }));
  it('takes a page number', async () => expect(await find(all, 'page 7')).toMatchObject({ page: 7 }));
  it.each(['Q', 'page 99'])('does not find %s', async (q) => expect(await find(all, q)).toBeNull());
  it('finds nothing when nothing is marked', async () => expect(await find([], '12')).toBeNull());
  it('keeps to the movement being played when bar numbers start again', async () => {
    const two = [mark('20', 2), mark('50', 4), mark('1', 6), mark('30', 8), mark('61', 10)];
    expect((await find(two, '25', 7))?.page).toBe(7);
    expect((await find(two, '25', 1))?.page).toBe(2);
    expect((await find(two, '55', 3))?.page).toBe(9);
  });
});

it('suggests the next rehearsal letter', () => {
  const at = (page: number) => ({ page, x: 0, y: 0 });
  expect(nextLabel([mark('A', 2), mark('C', 5)], at(3))).toBe('B');
  expect(nextLabel([mark('A', 2), mark('C', 5)], at(6))).toBe('D');
  expect(nextLabel([mark('Z', 1)], at(2))).toBe('AA');
  expect(nextLabel([], at(1))).toBe('');
});
