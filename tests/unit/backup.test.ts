import 'fake-indexeddb/auto';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openBackup } from '../../src/backup';
import * as db from '../../src/db';
import type { Item, Score } from '../../src/types';

// These need a browser, and only tidy up after a restore or save the file.
vi.mock('../../src/covers', () => ({ forgetCover: vi.fn() }));
vi.mock('../../src/pdf', () => ({ forgetDoc: vi.fn() }));
vi.mock('../../src/files', () => ({ saveFile: vi.fn() }));

const score = (id: string): Score => ({ id, name: `Score ${id}`, pageCount: 2, addedAt: 1, bytes: 4, lastPage: 1, bookmarks: [], links: [] });
const stamp: Item = { id: 'i', type: 'stamp', kind: 'downbow', x: 1, y: 2, size: 14, color: '#c8362b' };
const pdf = strToU8('%PDF');
const zip = (manifest: unknown, ids = ['a', 'b', 'c']) =>
  zipSync({ ...Object.fromEntries(ids.map((id) => [`scores/${id}.pdf`, pdf])), 'volti.json': strToU8(typeof manifest === 'string' ? manifest : JSON.stringify(manifest)) });
const open = (bytes: Uint8Array) => openBackup(new File([bytes as BlobPart], 'backup.zip'));
const manifest = (extra: object) => ({ app: 'volti', version: 1, scores: [], setlists: [], annotations: [], ...extra });

beforeEach(async () => {
  for (const s of await db.getScores()) await db.deleteScore(s.id);
  for (const s of await db.getSetlists()) await db.update('setlists', s.id, () => undefined);
});
afterEach(() => vi.restoreAllMocks());

it('restores the good scores around a bad one, and says which was left out', async () => {
  const unknown = { id: 'u', type: 'hologram', depth: 3 };
  const backup = await open(
    zip(
      manifest({
        scores: [score('a'), { id: 'b', name: 'Broken', bookmarks: 5 }, null, score('gone'), { ...score('c'), bookmarks: undefined, links: 'x' }],
        annotations: [null, { scoreId: 'a', page: 1, items: [stamp, { id: 'x', type: 'stroke' }, unknown] }, { scoreId: 'c', page: 'one', items: [stamp] }],
        setlists: [{ id: 's', name: 'Tonight', scoreIds: ['a', 'b', 5, 'c'] }, null, { id: 't', name: 'No list' }],
        customStamps: 'none',
        folders: ['Duets', 3],
      }),
    ),
  );
  expect(backup.total).toBe(3);
  const r = await backup.restore('keep');
  expect(r).toMatchObject({ added: 2, setlists: 2 });
  expect(r.notes).toBe(' Not restored: “Broken”, “Untitled”, “Score gone”. They are damaged or incomplete in this backup. 2 markings were damaged and left out.');
  expect(await db.getScores()).toEqual([score('a'), score('c')]);
  expect(await db.getAllItems('a')).toEqual([{ scoreId: 'a', page: 1, items: [stamp, unknown] }]);
  expect(await db.getSetlists()).toEqual([{ id: 's', name: 'Tonight', scoreIds: ['a', 'c'] }, { id: 't', name: 'No list', scoreIds: [] }]);
});

it('replaces a score whole or not at all', async () => {
  const mine = { ...score('a'), name: 'Mine', rev: 3 };
  await db.putFile('a', new ArrayBuffer(9));
  await db.putScore(mine);
  await db.putItems('a', 2, [stamp]);
  const backup = await open(zip(manifest({ scores: [score('a'), score('b')], annotations: [{ scoreId: 'a', page: 1, items: [stamp] }] })));
  expect(backup.overlap).toBe(1);

  const put = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
    if (this.name === 'annotations') throw new DOMException('full', 'QuotaExceededError');
    return put.apply(this, args);
  });
  const failed = await backup.restore('replace');
  vi.restoreAllMocks();
  expect(failed).toMatchObject({ added: 1, replaced: [], notes: ' Not restored: “Score a”. There is no storage left on this device.' });
  expect((await db.getScores())[0]).toEqual(mine);
  expect((await db.getFile('a'))!.byteLength).toBe(9);
  expect(await db.getAllItems('a')).toEqual([{ scoreId: 'a', page: 2, items: [stamp] }]);

  expect((await backup.restore('replace')).replaced).toContain('a');
  expect((await db.getScores())[0]).toEqual({ ...score('a'), rev: 4 });
  expect((await db.getFile('a'))!.byteLength).toBe(4);
  expect(await db.getAllItems('a')).toEqual([{ scoreId: 'a', page: 1, items: [stamp] }]);
});

it('says what is wrong with a file that cannot be read', async () => {
  const whole = zip(manifest({ scores: [score('a')] }));
  await expect(open(strToU8('hello'))).rejects.toThrow('not a Volti backup');
  await expect(open(zipSync({ 'a.txt': pdf }))).rejects.toThrow('not a Volti backup');
  await expect(open(whole.slice(0, whole.length - 40))).rejects.toThrow('incomplete or damaged');
  await expect(open(zip('{"app":"volti","sco'))).rejects.toThrow('incomplete or damaged');
  await expect(open(zip('null'))).rejects.toThrow('not a Volti backup');
  await expect(open(zip({ app: 'volti', version: 1 }))).rejects.toThrow('incomplete or damaged');
  await expect(open(zip({ app: 'volti', version: 2, library: {} }))).rejects.toThrow('newer version');
});

it('takes what it can from a newer backup, and says so', async () => {
  const r = await (await open(zip({ ...manifest({ scores: [score('a')] }), version: 2 }))).restore('keep');
  expect(r.added).toBe(1);
  expect(r.notes).toContain('newer version of Volti');
});
