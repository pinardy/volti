import 'fake-indexeddb/auto';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as db from '../../src/db';
import { ScoreChanged, fitToPages, lostPast, questionFor, swapBack, swapPdf, undone, type Size } from '../../src/replacePdf';
import type { Item, Score, StampItem } from '../../src/types';

const A4: Size = { w: 600, h: 800 };
const PAGES = 4;
const sizes = (n: number, size = A4) => Array.from({ length: n }, () => size);
const stamp = (page: number): StampItem => ({ id: `m${page}`, type: 'stamp', kind: 'downbow', x: 60, y: 80, size: 14, color: '#c8362b' });
const line = (page: number): Item => ({ id: `s${page}`, type: 'stroke', tool: 'pen', color: '#1f2023', width: 2, points: [60, 80, 300, 400] });
const at = (page: number) => ({ page, x: 150, y: 200 });

const score: Score = {
  id: 'suite',
  name: 'Suite',
  composer: 'Bach',
  tags: ['Orchestra'],
  pageCount: PAGES,
  addedAt: 1,
  bytes: 100,
  lastPage: 4,
  bookmarks: [1, 2, 3, 4].map((page) => ({ id: `b${page}`, page, title: `Page ${page}` })),
  links: [
    { id: 'l1', label: 'D.S.', from: at(3), to: at(2) },
    { id: 'l2', label: 'Coda', from: at(1), to: at(4) },
  ],
  places: [{ id: 'p', label: 'C', ...at(3) }],
  flags: [{ id: 'f', at: 5, ...at(2) }],
  cutPages: [2, 4],
  crop: { top: 0.05, right: 0, bottom: 0, left: 0 },
  pageCrops: { 2: { top: 0.1, right: 0, bottom: 0, left: 0 }, 4: { top: 0.2, right: 0, bottom: 0, left: 0 } },
  tempo: 96,
  rev: 2,
};
const records = [1, 2, 3, 4].map((page) => ({ page, items: [stamp(page), line(page)] }));
const stored = { score, records };

describe('fitting a score to another PDF', () => {
  it('keeps the play order where it still fits, and gives it up where pages are new', () => {
    const played = { score: { ...score, playOrder: [1, 2, 3, 2, 3, 4] }, records };
    expect(fitToPages(played, sizes(4), sizes(4), 250).score.playOrder).toEqual([1, 2, 3, 2, 3, 4]);
    expect(fitToPages(played, sizes(4), sizes(3), 250).score.playOrder).toEqual([1, 2, 3, 2, 3]);
    expect(fitToPages(played, sizes(4), sizes(6), 250).score).not.toHaveProperty('playOrder');
    expect(fitToPages({ score: { ...score, playOrder: [1, 2, 4, 3] }, records }, sizes(4), sizes(2), 250).score).not.toHaveProperty('playOrder');
  });

  it('changes nothing but the file when the pages are the same', () => {
    const fit = fitToPages(stored, sizes(4), sizes(4, { w: 600.2, h: 799.9 }), 250);
    expect(fit.score).toEqual({ ...score, bytes: 250, rev: 3 });
    // The very same markings, so they need not be stored again.
    fit.records.forEach((r, i) => expect(r).toBe(records[i]));
  });

  it('stretches what is on a page of another size, so it stays over the same spot', () => {
    // Page 2 is twice as wide and half as tall again; the others are as they were.
    const now = [A4, { w: 1200, h: 1200 }, A4, A4];
    const more: Item[] = [{ id: 'c', type: 'carry', x: 100, y: 600, w: 400, h: 100 }, { id: 't', type: 'text', x: 30, y: 40, size: 12, color: '#1f2023', text: 'V' }];
    const fit = fitToPages({ score, records: [{ page: 2, items: [stamp(2), line(2), ...more] }, records[2]] }, sizes(4), now, 1);
    expect(fit.records[0].items).toEqual([
      { ...stamp(2), x: 120, y: 120, size: 24.25 },
      { ...line(2), width: 3.46, points: [120, 120, 600, 600] },
      { id: 'c', type: 'carry', x: 200, y: 900, w: 800, h: 150 },
      { id: 't', type: 'text', x: 60, y: 60, size: 20.78, color: '#1f2023', text: 'V' },
    ]);
    expect(fit.records[1]).toBe(records[2]);
    expect(fit.score.flags).toEqual([{ id: 'f', at: 5, page: 2, x: 300, y: 300 }]);
    expect(fit.score.places).toEqual(score.places);
    expect(fit.score.links[0]).toEqual({ id: 'l1', label: 'D.S.', from: at(3), to: { page: 2, x: 300, y: 300 } });
    // Margins are fractions of the page, which fit any size.
    expect(fit.score.pageCrops).toEqual(score.pageCrops);
    expect(fit.score.crop).toEqual(score.crop);
  });

  it('keeps everything on its page number when the new PDF is longer', () => {
    const fit = fitToPages(stored, sizes(4), sizes(6), 1);
    expect(fit.score).toEqual({ ...score, pageCount: 6, bytes: 1, rev: 3 });
    expect(fit.records).toEqual(records);
  });

  it('leaves out what is on, or leads to, pages a shorter PDF does not have', () => {
    const fit = fitToPages(stored, sizes(4), sizes(2), 1);
    expect(fit.score).toMatchObject({ pageCount: 2, lastPage: 2, name: 'Suite', composer: 'Bach', tags: ['Orchestra'], tempo: 96, places: [], cutPages: [2], pageCrops: { 2: score.pageCrops![2] } });
    expect(fit.score.bookmarks.map((b) => b.page)).toEqual([1, 2]);
    expect(fit.score.links).toEqual([]);
    expect(fit.score.flags).toEqual(score.flags);
    expect(fit.records.map((r) => r.page)).toEqual([1, 2]);
  });

  it('does not invent what the score never had', () => {
    const plain: Score = { id: 'p', name: 'Plain', pageCount: 2, addedAt: 0, bytes: 0, lastPage: 0, bookmarks: [], links: [] };
    expect(fitToPages({ score: plain, records: [] }, sizes(2), sizes(3), 9)).toEqual({ score: { ...plain, pageCount: 3, bytes: 9, lastPage: 1, rev: 1 }, records: [] });
  });

  it('keeps a damaged marking, or one of a newer kind, as it is', () => {
    const odd = [{ id: 'x', type: 'stroke', tool: 'pen', color: '#000000', width: 2 }, { id: 'y', type: 'hologram', depth: 3, x: 5 }] as unknown as Item[];
    const fit = fitToPages({ score, records: [{ page: 1, items: [...odd, stamp(1)] }] }, sizes(4), sizes(4, { w: 1200, h: 1600 }), 1);
    expect(fit.records[0].items).toEqual([...odd, { ...stamp(1), x: 120, y: 160, size: 28 }]);
  });

  it('leaves markings where they are when the old pages cannot be measured', () => {
    expect(fitToPages(stored, [], sizes(4, { w: 1200, h: 1600 }), 1).records).toEqual(records);
  });
});

describe('what is asked first', () => {
  it('is nothing when the new PDF has as many pages', () => expect(questionFor(stored, 4)).toBeNull());

  it('says that a longer PDF keeps everything', () => {
    expect(questionFor(stored, 6)).toBe('The new PDF has 6 pages and this score has 4. Markings stay on the same page numbers.');
  });

  it('names the pages whose markings a shorter PDF would cost, and what leads to them', () => {
    expect(lostPast(stored, 2)).toEqual({ pages: [3, 4], bookmarks: 2, links: 2 });
    expect(questionFor(stored, 2)).toBe(
      'The new PDF has 2 pages and this score has 4. Markings stay on the same page numbers. Markings on pages 3 and 4 will be removed. 2 bookmarks and 2 jump links that lead past page 2 will be removed too.',
    );
    expect(questionFor({ score: { ...score, bookmarks: [], links: [] }, records }, 3)).toContain('same page numbers. Markings on page 4 will be removed.');
    expect(questionFor({ score: { ...score, places: [], links: [] }, records: [] }, 3)).toContain('same page numbers. 1 bookmark that leads past page 3 will be removed.');
  });

  it('says so when the play order will not fit', () => {
    const played = { score: { ...score, playOrder: [1, 2, 3, 2, 3, 4] }, records };
    expect(questionFor(played, 6)).toBe('The new PDF has 6 pages and this score has 4. Markings stay on the same page numbers. The play order will not fit any more, so the pages will be played in the order of the PDF.');
    expect(questionFor(played, 3)).not.toContain('play order');
    expect(questionFor(played, 4)).toBeNull();
  });

  it('counts a flag or a letter as a marking on its page', () => {
    expect(lostPast({ score, records: [] }, 1).pages).toEqual([2, 3]);
  });

  it('counts the pages when there are many, and says so when nothing is lost', () => {
    const long = { score: { ...score, pageCount: 9, bookmarks: [], links: [], places: [], flags: [] }, records: [2, 4, 5, 6, 7, 8].map((page) => ({ page, items: [stamp(page)] })) };
    expect(questionFor(long, 3)).toContain('Markings on 5 pages will be removed.');
    expect(questionFor(long, 1)).toBe('The new PDF has 1 page and this score has 9. Markings stay on the same page numbers. Markings on 6 pages will be removed.');
    expect(questionFor(long, 8)).toBe('The new PDF has 8 pages and this score has 9. Markings stay on the same page numbers. Nothing is marked after page 8.');
  });
});

const file = (byte: number, length = 8) => new Uint8Array(length).fill(byte).buffer;
const everything = async () => ({ score: await db.getScore('suite'), file: [...new Uint8Array((await db.getFile('suite'))!)], records: (await db.getAllItems('suite')).map(({ page, items }) => ({ page, items })) });

describe('replacing what is stored', () => {
  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory();
    db.reconnect();
    await db.putFile('suite', file(1));
    await db.putScore(score);
    for (const { page, items } of records) await db.putItems('suite', page, items);
  });
  afterEach(() => vi.restoreAllMocks());

  it('puts the new file, the record and the markings there together', async () => {
    const swap = await swapPdf('suite', file(2, 16), 2, sizes(4), [A4, { w: 1200, h: 1600 }]);
    const now = await everything();
    expect(now.file).toEqual([...new Uint8Array(file(2, 16))]);
    expect(now.score).toMatchObject({ pageCount: 2, bytes: 16, rev: 3, lastPage: 2 });
    expect(now.records).toEqual([records[0], { page: 2, items: [{ ...stamp(2), x: 120, y: 160, size: 28 }, { ...line(2), width: 4, points: [120, 160, 600, 800] }] }]);
    expect(swap).toMatchObject({ before: { score, records }, after: { score: now.score, records: now.records } });
    expect([...new Uint8Array(swap!.before.file!)]).toEqual([...new Uint8Array(file(1))]);
  });

  it('takes the markings as they are stored at that moment, not as a window last saw them', async () => {
    const late: Item = { ...stamp(1), id: 'late' };
    await db.putItems('suite', 1, [...records[0].items, late]);
    await db.update('scores', 'suite', (s) => ({ ...(s as Score), name: 'Suite in D' }));
    await swapPdf('suite', file(2), 2, sizes(4), sizes(4, { w: 300, h: 400 }));
    const now = await everything();
    expect(now.score!.name).toBe('Suite in D');
    expect(now.records[0].items[2]).toEqual({ ...late, x: 30, y: 40, size: 7 });
  });

  it.each(['scores', 'files', 'annotations'])('changes nothing when writing to %s is refused', async (name) => {
    const before = await everything();
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (this.name === name) throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    });
    await expect(swapPdf('suite', file(2), 2, sizes(4), sizes(4, { w: 300, h: 400 }))).rejects.toMatchObject({ name: 'QuotaExceededError' });
    vi.restoreAllMocks();
    expect(await everything()).toEqual(before);
  });

  it('changes nothing when the app is closed part of the way through', async () => {
    const before = await everything();
    const put = IDBObjectStore.prototype.put;
    let writes = 0;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      const request = put.apply(this, args);
      const { transaction } = this;
      // What a browser does with a transaction whose page goes away: here once the file and the record are in.
      if (++writes === 3) request.addEventListener('success', () => transaction.abort());
      return request;
    });
    await expect(swapPdf('suite', file(2), 2, sizes(4), sizes(2, { w: 300, h: 400 }))).rejects.toThrow();
    vi.restoreAllMocks();
    expect(await everything()).toEqual(before);
  });

  it('changes nothing when the pages were edited after they were measured', async () => {
    await db.update('scores', 'suite', (s) => ({ ...(s as Score), rev: 3 }));
    const before = await everything();
    await expect(swapPdf('suite', file(2), 2, sizes(4), sizes(4))).rejects.toBeInstanceOf(ScoreChanged);
    expect(await everything()).toEqual(before);
  });

  it('does nothing for a score that has been deleted', async () => {
    await db.deleteScore('suite');
    expect(await swapPdf('suite', file(2), 2, sizes(4), sizes(4))).toBeNull();
    expect(await db.getFile('suite')).toBeUndefined();
    expect(await db.getScores()).toEqual([]);
  });

  it('is undone exactly: the old file, and everything that was stretched or left out', async () => {
    const before = await everything();
    const swap = (await swapPdf('suite', file(2), 2, sizes(4), [A4, { w: 911, h: 1333 }]))!;
    expect((await everything()).records).not.toEqual(before.records.slice(0, 2));
    await swapBack('suite', swap, swap.before.file!);
    const now = await everything();
    expect(now.file).toEqual(before.file);
    expect(now.records).toEqual(before.records);
    // A revision of its own, so no picture of the new pages is taken for the old ones.
    expect(now.score).toEqual({ ...score, rev: 4 });
  });

  it('is undone with the play order it gave up', async () => {
    const playOrder = [1, 2, 3, 2, 3, 4];
    await db.putScore({ ...score, playOrder });
    const swap = (await swapPdf('suite', file(2), 2, sizes(4), sizes(6)))!;
    expect(swap.after.score).not.toHaveProperty('playOrder');
    await swapBack('suite', swap, swap.before.file!);
    expect((await everything()).score).toEqual({ ...score, playOrder, rev: 4 });
  });

  it('is undone without losing what was marked or changed in the meantime', async () => {
    const swap = (await swapPdf('suite', file(2), 2, sizes(4), sizes(2, { w: 1200, h: 1600 })))!;
    const since: Item = { ...stamp(1), id: 'since', x: 500 };
    await db.putItems('suite', 1, [...swap.after.records[0].items, since]);
    await db.update('scores', 'suite', (s) => ({ ...(s as Score), name: 'Suite in D', bookmarks: [...(s as Score).bookmarks, { id: 'new', page: 1, title: 'Start' }], lastPage: 1 }));
    await swapBack('suite', swap, swap.before.file!);
    const now = await everything();
    expect(now.records).toEqual([{ page: 1, items: [...records[0].items, since] }, ...records.slice(1)]);
    expect(now.score).toMatchObject({ name: 'Suite in D', pageCount: 4, bytes: 100, links: score.links, places: score.places, cutPages: [2, 4], pageCrops: score.pageCrops });
    expect(now.score!.bookmarks.map((b) => b.id).sort()).toEqual(['b1', 'b2', 'b3', 'b4', 'new']);
  });

  it('is not undone once the pages have been edited again', async () => {
    const swap = (await swapPdf('suite', file(2), 2, sizes(4), sizes(4)))!;
    await db.update('scores', 'suite', (s) => ({ ...(s as Score), rev: 9 }));
    await expect(swapBack('suite', swap, swap.before.file!)).rejects.toBeInstanceOf(ScoreChanged);
    expect((await everything()).file).toEqual([...new Uint8Array(file(2))]);
  });

  it('works out the way back from what is stored', () => {
    const after = fitToPages(stored, sizes(4), sizes(4), 7);
    expect(undone({ before: stored, after }, after)).toEqual({ score: { ...score, rev: 4 }, records });
  });
});
