import 'fake-indexeddb/auto';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as db from '../../src/db';
import { applyPageEdits, planOf, type PlanPage } from '../../src/pageEdit';
import type { Item, Score } from '../../src/types';

const W = 600;
const H = 800;
const PAGES = 4;
const mark = (page: number): Item => ({ id: `m${page}`, type: 'stamp', kind: 'downbow', x: page * 10, y: 20, size: 14, color: '#c8362b' });
const box = (page: number): Item => ({ id: `c${page}`, type: 'cut', x: 100, y: 200, w: 50, h: 20 });
const at = (page: number) => ({ page, x: page * 10, y: 20 });

const score: Score = {
  id: 'suite',
  name: 'Suite',
  pageCount: PAGES,
  addedAt: 1,
  bytes: 0,
  lastPage: 4,
  bookmarks: [1, 2, 3, 4].map((page) => ({ id: `b${page}`, page, title: `Page ${page}` })),
  links: [{ id: 'l', label: 'D.S.', from: at(3), to: at(2) }],
  places: [{ id: 'p', label: 'C', ...at(3) }],
  flags: [{ id: 'f', at: 5, ...at(2) }],
  cutPages: [2, 4],
  pageCrops: { 3: { top: 0.1, right: 0, bottom: 0, left: 0 } },
};

/** Each page has a height of its own, so it can be told where it went. */
async function pdf(pages: number) {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= pages; i++) doc.addPage([W, H + i]);
  return (await doc.save()).slice().buffer;
}

const heights = async (id: string) => (await PDFDocument.load((await db.getFile(id))!)).getPages().map((p) => p.getHeight() - H);
const saved = async (id = 'suite') => (await db.getScores()).find((s) => s.id === id)!;
const items = async (id = 'suite') => Object.fromEntries((await db.getAllItems(id)).map((r) => [r.page, r.items]));
const everything = async () => ({ scores: await db.getScores(), heights: await heights('suite'), items: await items() });
/** The pages in this order, by their old numbers. */
const plan = (...pages: number[]): PlanPage[] => pages.map((n) => planOf(score)[n - 1]);
const edit = (pages: PlanPage[], from = score) => applyPageEdits(from, pages, { suite: from }, 'Part');

beforeEach(async () => {
  for (const s of await db.getScores()) await db.deleteScore(s.id);
  await db.putFile('suite', await pdf(PAGES));
  await db.putScore(score);
  for (let page = 1; page <= PAGES; page++) await db.putItems('suite', page, [mark(page), box(page)]);
});
afterEach(() => vi.restoreAllMocks());

describe('what was on a page goes along with it', () => {
  it('when pages are put in another order', async () => {
    await edit(plan(4, 3, 2, 1));
    const s = await saved();
    expect(await heights('suite')).toEqual([4, 3, 2, 1]);
    expect(s.bookmarks.map((b) => [b.title, b.page])).toEqual([['Page 1', 4], ['Page 2', 3], ['Page 3', 2], ['Page 4', 1]]);
    expect(s.links).toEqual([{ id: 'l', label: 'D.S.', from: { ...at(3), page: 2 }, to: { ...at(2), page: 3 } }]);
    expect(s.places).toEqual([{ id: 'p', label: 'C', ...at(3), page: 2 }]);
    expect(s.flags).toEqual([{ id: 'f', at: 5, ...at(2), page: 3 }]);
    expect(new Set(s.cutPages)).toEqual(new Set([1, 3]));
    expect(s.pageCrops).toEqual({ 2: score.pageCrops![3] });
    expect(Object.entries(await items()).map(([page, list]) => [Number(page), (list[0] as { x: number }).x])).toEqual([[1, 40], [2, 30], [3, 20], [4, 10]]);
    expect(s.rev).toBe(1);
  });

  it('when one is deleted', async () => {
    await edit(plan(1, 3, 4));
    const s = await saved();
    expect(await heights('suite')).toEqual([1, 3, 4]);
    expect(s).toMatchObject({ pageCount: 3, lastPage: 3, links: [], flags: [], cutPages: [3], places: [{ page: 2 }] });
    expect(s.bookmarks.map((b) => [b.title, b.page])).toEqual([['Page 1', 1], ['Page 3', 2], ['Page 4', 3]]);
    expect(Object.values(await items()).map((list) => (list[0] as { x: number }).x)).toEqual([10, 30, 40]);
  });

  it('when one is turned', async () => {
    const pages = planOf(score);
    pages[2].rotate = 90;
    await edit(pages);
    const s = await saved();
    // A quarter turn clockwise: from the top left, x runs down the right-hand side.
    const turned = { page: 3, x: H + 3 - 20, y: 30 };
    expect(s.places).toEqual([{ id: 'p', label: 'C', ...turned }]);
    expect(s.links[0]).toMatchObject({ from: turned, to: at(2) });
    expect(s.pageCrops).toEqual({});
    expect((await items())[3]).toMatchObject([{ x: turned.x, y: turned.y }, { x: H + 3 - 220, y: 100, w: 20, h: 50 }]);
    expect((await items())[2]).toMatchObject([{ x: 20, y: 20 }, { x: 100, y: 200, w: 50, h: 20 }]);
  });

  it('white-out as well, turned with its page and still white-out', async () => {
    const strip: Item = { id: 'w', type: 'stroke', tool: 'whiteout', color: '#ffffff', width: 11, points: [100, 200, 300, 200], straight: true, layer: 'mine' };
    await db.putItems('suite', 3, [strip]);
    const [third, ...rest] = plan(3, 1, 2, 4);
    await edit([{ ...third, rotate: 90 }, ...rest]);
    expect((await items())[1]).toEqual([{ ...strip, id: expect.any(String), points: [H + 3 - 200, 100, H + 3 - 200, 300] }]);
  });

  it('when one is duplicated, and the copy turned', async () => {
    const copy = { ...planOf(score)[2], rotate: 180 };
    await edit([...plan(1, 2, 3), copy, ...plan(4)]);
    const s = await saved();
    // Named places stay with the first copy, which was not turned. Markings are on both.
    expect(s.places).toEqual([{ id: 'p', label: 'C', ...at(3) }]);
    expect(s.links[0].from).toEqual(at(3));
    expect(s.cutPages).toEqual([2, 5]);
    const now = await items();
    expect(now[3]).toMatchObject([{ x: 30, y: 20 }, {}]);
    expect(now[4]).toMatchObject([{ x: W - 30, y: H + 3 - 20 }, {}]);
    expect(now[3][0].id).not.toBe(now[4][0].id);
  });

  it('when some move to a new score', async () => {
    const pages = planOf(score);
    pages[1].out = pages[2].out = true;
    const { newScore } = await edit(pages);
    expect(await heights('suite')).toEqual([1, 4]);
    expect(await heights(newScore!.id)).toEqual([2, 3]);
    expect(await saved(newScore!.id)).toMatchObject({ name: 'Part', pageCount: 2, links: [{ from: { page: 2 }, to: { page: 1 } }], places: [{ page: 2 }], flags: [{ page: 1 }], cutPages: [1] });
    expect(await saved()).toMatchObject({ links: [], places: [], flags: [], cutPages: [2] });
    expect(Object.keys(await items(newScore!.id))).toEqual(['1', '2']);
  });

  describe('and so does its place in the play order', () => {
    const played = { ...score, playOrder: [1, 2, 3, 2, 3, 4] };
    const blank: PlanPage = { key: 'blank', src: null, page: 0, rotate: 0, out: false };

    it('when pages are moved: what is played stays the same, under the new numbers', async () => {
      expect(await edit(plan(1, 3, 2, 4), played)).toMatchObject({ orderLost: false });
      expect((await saved()).playOrder).toEqual([1, 3, 2, 3, 2, 4]);
    });

    it('when one is deleted: it leaves the order', async () => {
      await edit(plan(1, 2, 4), played);
      expect((await saved()).playOrder).toEqual([1, 2, 2, 3]);
    });

    it('when one moves to a new score, which is played in the order of its PDF', async () => {
      const pages = planOf(score);
      pages[3].out = true;
      const { newScore } = await edit(pages, played);
      expect((await saved()).playOrder).toEqual([1, 2, 3, 2, 3]);
      expect(await saved(newScore!.id)).not.toHaveProperty('playOrder');
    });

    it('but it is given up when a page is added or copied, and that is told', async () => {
      expect(await edit([...plan(1, 2), blank, ...plan(3, 4)], played)).toMatchObject({ pageCount: 5, orderLost: true });
      expect(await saved()).not.toHaveProperty('playOrder');
    });

    it('a copy of a page has no place in it either', async () => {
      expect(await edit([...plan(1, 2), { ...planOf(score)[1], key: 'copy' }, ...plan(3, 4)], played)).toMatchObject({ orderLost: true });
      expect(await saved()).not.toHaveProperty('playOrder');
    });

    it('nothing is told for a score that had none', async () => {
      expect(await edit([...plan(1, 2), blank, ...plan(3, 4)])).toMatchObject({ orderLost: false });
    });
  });

  it('when a marking on it is damaged or from a newer version: it is kept as it is', async () => {
    const odd = [{ id: 'x', type: 'stroke', tool: 'pen', color: '#000000', width: 2 }, { id: 'y', type: 'hologram', depth: 3 }] as unknown as Item[];
    await db.putItems('suite', 3, odd);
    const pages = planOf(score);
    pages[2].rotate = 90;
    await edit(pages);
    expect((await items())[3]).toEqual(odd.map((i) => ({ ...i, id: expect.any(String) })));
  });
});

describe('an edit that cannot be saved changes nothing', () => {
  const real = IDBObjectStore.prototype.put;
  const full = () => new DOMException('full', 'QuotaExceededError');
  const split = () => planOf(score).map((p, i) => ({ ...p, out: i === 0, rotate: 90 }));

  it.each(['scores', 'files', 'annotations'])('when writing to %s is refused', async (name) => {
    const before = await everything();
    let left = 1;
    // The second write is refused, so one of the two scores has been written by then.
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (this.name === name && left-- <= 0) throw full();
      return real.apply(this, args);
    });
    const error: unknown = await edit(split()).catch((e: unknown) => e);
    vi.restoreAllMocks();
    expect(await everything()).toEqual(before);
    expect(error).toMatchObject({ message: expect.stringContaining('nothing was changed') });
  });

  it('when the app is closed part of the way through', async () => {
    const before = await everything();
    let writes = 0;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      const request = real.apply(this, args);
      const { transaction } = this;
      // What a browser does with a transaction whose page goes away.
      if (++writes === 4) request.addEventListener('success', () => transaction.abort());
      return request;
    });
    await expect(edit(split())).rejects.toThrow();
    vi.restoreAllMocks();
    expect(await everything()).toEqual(before);
  });
});
