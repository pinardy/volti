import { describe, expect, it } from 'vitest';
import { applyChanges, rebase, reuse, same } from '../../src/merge';

const m = (id: string, x = 0) => ({ id, x });
const ids = (list: { id: string }[]) => list.map((i) => i.id).join('');

describe('putting changed markings onto a page', () => {
  it('keeps what was added elsewhere', () => {
    expect(ids(rebase([m('a'), m('z')], [m('a')], [m('a'), m('b')]))).toBe('azb');
    expect(ids(rebase([m('a'), m('z')], [m('a')], []))).toBe('z');
  });
  it('keeps everything on a page that had not been read', () => expect(ids(rebase([m('a'), m('b')], [], [m('c')]))).toBe('abc'));
  it('does not bring back what was removed elsewhere', () => expect(rebase([m('b')], [m('a'), m('b')], [m('a', 5), m('b')])).toEqual([m('b')]));
  it('changes only what was changed', () => expect(rebase([m('a', 1), m('b', 2)], [m('a'), m('b')], [m('a'), m('b', 9)])).toEqual([m('a', 1), m('b', 9)]));
  it('puts pieces of an erased line where the line was', () => {
    expect(ids(rebase([m('a'), m('b'), m('c')], [m('a'), m('b'), m('c')], [m('a'), m('p'), m('q'), m('c')]))).toBe('apqc');
    expect(ids(rebase([m('b')], [m('b')], [m('a'), m('b')]))).toBe('ab');
  });
  it('gives back the same list when there is nothing to do', () => {
    const now = [m('a'), m('b')];
    expect(rebase(now, [m('a')], [m('a')])).toBe(now);
    expect(rebase(now, [m('c')], [])).toBe(now);
    expect(rebase(now, [], [m('a')])).toBe(now);
  });
  it('does not take rounding of a stamp for a change', () => {
    const now = [{ id: 'a', size: 20, color: 'red' }];
    expect(rebase(now, [{ id: 'a', size: 18, color: 'blue' }], [{ id: 'a', size: 18.001, color: 'blue' }])).toBe(now);
  });
  it('leaves alone, in undo, what was changed since', () => {
    const now = [m('a', 7), m('b')];
    expect(rebase(now, [m('a')], [], true)).toBe(now);
    expect(rebase(now, [m('a')], [m('a', 3)], true)).toBe(now);
    expect(rebase(now, [], [m('a', 3)], true)).toBe(now);
    expect(ids(rebase(now, [m('b')], [], true))).toBe('a');
  });
});

describe('putting changes onto a record', () => {
  const change = (stored: unknown, before: unknown, after: unknown) => applyChanges(stored, [{ before, after }]);
  it('writes only the fields that changed', () =>
    expect(change({ id: 's', name: 'New', lastPage: 1 }, { id: 's', name: 'Old', lastPage: 1 }, { id: 's', name: 'Old', lastPage: 4 })).toEqual({ id: 's', name: 'New', lastPage: 4 }));
  it('puts lists together', () => {
    expect(change({ flags: [m('a'), m('z')] }, { flags: [m('a')] }, { flags: [m('a'), m('b')] })).toEqual({ flags: [m('a'), m('z'), m('b')] });
    expect(change({ flags: [m('z')] }, {}, { flags: [m('b')] })).toEqual({ flags: [m('z'), m('b')] });
    expect(change({ cutPages: [2, 9] }, { cutPages: [2] }, { cutPages: [2, 5] })).toEqual({ cutPages: [2, 5, 9] });
    expect(change({ cutPages: [9] }, { cutPages: [2] }, { cutPages: [2, 5] })).toEqual({ cutPages: [5, 9] });
  });
  it('keeps a piece that is in a setlist twice', () => {
    expect(change({ scoreIds: ['a', 'b', 'z'] }, { scoreIds: ['a', 'b'] }, { scoreIds: ['a', 'b', 'a'] })).toEqual({ scoreIds: ['a', 'b', 'a', 'z'] });
    expect(change({ scoreIds: ['a', 'b', 'a'] }, { scoreIds: ['b', 'a', 'a'] }, { scoreIds: ['b', 'a'] })).toEqual({ scoreIds: ['b', 'a'] });
  });
  it('takes a play order whole, with its repeats, in the order it was set', () => {
    expect(change({ playOrder: [1, 2, 3, 2, 3] }, { playOrder: [1, 2, 3, 2, 3] }, { playOrder: [1, 2, 1, 2, 3] })).toEqual({ playOrder: [1, 2, 1, 2, 3] });
    // Set in two windows: the one set last stands, and they are not mixed.
    expect(change({ playOrder: [3, 2, 1] }, { playOrder: [1, 2, 3, 2, 3] }, { playOrder: [1, 2, 1, 2, 3] })).toEqual({ playOrder: [1, 2, 1, 2, 3] });
    expect(change({ name: 'A' }, {}, { playOrder: [2, 1, 2] })).toEqual({ name: 'A', playOrder: [2, 1, 2] });
    expect(change({ name: 'A', playOrder: [2, 1] }, { playOrder: [2, 1] }, { playOrder: undefined })).toEqual({ name: 'A' });
    expect(change({ name: 'A', playOrder: [3, 1] }, { playOrder: [2, 1] }, {})).toEqual({ name: 'A' });
  });
  it('keeps the margins of other pages', () => expect(change({ pageCrops: { 1: { top: 1 } } }, {}, { pageCrops: { 2: { top: 2 } } })).toEqual({ pageCrops: { 1: { top: 1 }, 2: { top: 2 } } }));
  it('takes a field away', () => expect(change({ crop: 1, a: 2 }, { crop: 1 }, {})).toEqual({ a: 2 }));
  it('adds a setting to settings stored before there was one, and keeps the others as stored', () =>
    expect(change({ librarySort: 'added', theme: 'light' }, { librarySort: 'added', theme: 'dark', libraryView: 'covers' }, { librarySort: 'added', theme: 'dark', libraryView: 'list' })).toEqual({
      librarySort: 'added',
      theme: 'light',
      libraryView: 'list',
    }));
  it('makes, changes and removes in order, and brings nothing back', () => {
    expect(applyChanges(undefined, [{ before: null, after: { id: 'a', n: 1 } }, { before: { id: 'a', n: 1 }, after: { id: 'a', n: 2 } }])).toEqual({ id: 'a', n: 2 });
    expect(change(undefined, { id: 'a' }, { id: 'a', n: 2 })).toBeNull();
    expect(change({ id: 'a' }, { id: 'a' }, null)).toBeNull();
  });
});

it('tells the same data from different data', () => {
  expect(same({ a: [1, { b: 2 }], c: undefined }, { a: [1, { b: 2 }] })).toBe(true);
  expect(same({ a: [1, 2] }, { a: [1] })).toBe(false);
  expect(same([], {})).toBe(false);
  expect(same(null, {})).toBe(false);
});

it('keeps the objects that have not changed', () => {
  const old = [m('a'), m('b')];
  const next = reuse(old, [m('a'), m('b', 2)]);
  expect(next[0]).toBe(old[0]);
  expect(next[1]).toEqual(m('b', 2));
  expect(reuse(old, [m('a'), m('b')])).toBe(old);
});
