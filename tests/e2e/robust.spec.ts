import type { Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { readFile } from 'node:fs/promises';
import type { Item, Score } from '../../src/types';
import { drag, expect, openScore, pagesShown, ready, stored, test } from './helpers';

const stamp = (id: string, x = 200): Item => ({ id, type: 'stamp', kind: 'downbow', x, y: 200, size: 20, color: '#c8362b' });
/** A stroke whose points went missing, and a marking from a version still to come. */
const damaged = { id: 'bad', type: 'stroke', tool: 'pen', color: '#000000', width: 2 } as unknown as Item;
const unknown = { id: 'new', type: 'hologram', x: 10, y: 10 } as unknown as Item;

/** Change a record in storage behind the app's back. */
const store = (page: Page, name: 'scores' | 'annotations', value: unknown) =>
  page.evaluate(
    async ([name, value]) => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const q = indexedDB.open('leggio');
        q.onsuccess = () => resolve(q.result);
      });
      await new Promise<void>((resolve) => {
        const tx = db.transaction(name, 'readwrite');
        tx.objectStore(name).put(value);
        tx.oncomplete = () => resolve();
      });
      db.close();
    },
    [name, value] as const,
  );

const mark = async (page: Page, n: number, items: Item[]) => store(page, 'annotations', { scoreId: (await stored(page)).scores[0].id, page: n, items });

test('a damaged marking costs its page the markings, never the music', async ({ page }) => {
  await openScore(page);
  const items = [stamp('good'), damaged];
  await mark(page, 2, items);
  await page.reload();
  await ready(page);
  // Turning to it, and past it, works as ever. The markings that are sound still show.
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => pagesShown(page)).toBe('2');
  await expect(page.locator('.stage .sheet-canvas canvas')).toBeVisible();
  await expect(page.locator('.stage .ink g')).toHaveCount(1);
  await expect(page.getByText('A marking here is damaged')).toBeVisible();
  // The page overview draws it too. (Turning the page hid the bars.)
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Show all pages/ }).click();
  await expect(page.locator('.thumb').nth(1).locator('img')).toBeVisible();
  await page.getByRole('button', { name: 'Close page overview' }).click();
  // The next page can be marked.
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => pagesShown(page)).toBe('3');
  await expect(page.getByText('A marking here is damaged')).toHaveCount(0);
  await page.keyboard.press('p');
  await drag(page, [200, 400], [400, 420]);
  await expect.poll(async () => (await stored(page)).annotations.map((a) => a.page)).toEqual([2, 3]);
  expect((await stored(page)).annotations[0].items).toEqual(items);
});

test('the page can be marked again once the layer with the damaged marking is hidden', async ({ page }) => {
  await openScore(page);
  await mark(page, 1, [{ ...damaged, layer: 'teacher' }]);
  await page.reload();
  await ready(page);
  await expect(page.getByText('A marking here is damaged')).toBeVisible();
  await page.getByRole('button', { name: 'View options and export' }).click();
  await page.locator('.menu-item', { hasText: 'Layers' }).click();
  await page.getByRole('switch', { name: 'Show Teacher' }).click();
  await expect(page.getByText('A marking here is damaged')).toHaveCount(0);
});

test('a marking from a newer version is not shown, and not lost when the page is marked', async ({ page }) => {
  await openScore(page);
  await mark(page, 1, [unknown]);
  await page.reload();
  await ready(page);
  await page.keyboard.press('p');
  await drag(page, [200, 400], [400, 420]);
  await page.keyboard.press('e');
  await drag(page, [300, 300], [300, 500]);
  await expect.poll(async () => (await stored(page)).annotations[0].items).toEqual([unknown]);
});

test('when the app cannot be shown there is a way to back up, and back to the library', async ({ page }) => {
  await openScore(page);
  await mark(page, 1, [stamp('mine')]);
  const before = (await stored(page)).scores[0];
  const broken = { ...before, bookmarks: undefined } as unknown as Score;
  await store(page, 'scores', broken);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();

  // Reloading opens the same score, which fails again.
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Back up my library' }).click();
  const zip = unzipSync(new Uint8Array(await readFile(await (await download).path())));
  const manifest = JSON.parse(strFromU8(zip['volti.json'])) as { scores: Score[]; annotations: { items: Item[] }[] };
  expect(manifest.scores.map((s) => s.id)).toEqual([before.id]);
  expect(manifest.annotations[0].items).toEqual([stamp('mine')]);
  expect(zip[`scores/${before.id}.pdf`].length).toBe(before.bytes);
  await expect(page.getByRole('status')).toContainText('Backup ready: 1 score.');

  await page.getByRole('button', { name: 'Back to the library' }).click();
  await expect(page.getByRole('heading', { name: 'Back to the music' })).toBeVisible();
  await page.getByRole('button', { name: 'Open the library' }).click();
  await expect(page.locator('.drawer').getByText(before.name).first()).toBeVisible();
  // Nothing was deleted or changed on the way.
  const after = await stored(page);
  expect(after.scores).toEqual([broken]);
  expect(after.annotations[0].items).toEqual([stamp('mine')]);
});

test('storage that cannot be opened says so instead of showing nothing', async ({ page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('no', 'InvalidStateError');
    };
  });
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
});

test('importing markings takes the sound ones and says what was left out', async ({ page }) => {
  await openScore(page);
  await mark(page, 1, [stamp('mine')]);
  const file = {
    app: 'volti-markings',
    version: 9,
    scoreName: 'x',
    pageCount: 24,
    fingerprint: null,
    layers: [{ id: 'l', name: 'Friend' }],
    pages: [{ page: 1, items: [{ ...stamp('theirs', 300), layer: 'l' }, damaged, unknown] }, { page: 99, items: [stamp('off')] }],
    bookmarks: [{ id: 'b', page: 3, title: 'Trio' }, { id: 'c', title: 'Nowhere' }],
    links: [{ id: 'k' }],
    somethingNew: true,
  };
  const importing = async (content: string) => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Import markings' }).click();
    await (await chooser).setFiles({ name: 'markings.json', mimeType: 'application/json', buffer: Buffer.from(content) });
  };
  const toast = page.locator('.toast');
  await page.reload();
  await ready(page);
  await page.getByRole('button', { name: 'View options and export' }).click();
  await page.locator('.menu-item', { hasText: 'Layers' }).click();
  await importing(JSON.stringify(file));
  await expect(toast).toContainText('Added 1 marking on a new layer. The file was made with a newer version of Volti. 4 markings were damaged and left out. 1 marking of a kind this version does not know was left out.');
  await expect(page.getByText('Friend (imported)')).toBeVisible();
  await expect(page.locator('.stage .ink-main > g')).toHaveCount(2);
  const after = await stored(page);
  const layer = after.scores[0].layers!.find((l) => l.name === 'Friend (imported)')!.id;
  expect(after.annotations.map((a) => a.items)).toEqual([[stamp('mine'), { ...stamp('theirs', 300), id: expect.any(String), layer }]]);
  expect(after.scores[0].bookmarks).toEqual([{ id: expect.any(String), page: 3, title: 'Trio' }]);

  await importing(JSON.stringify({ app: 'volti-markings', version: 9, sheets: {} }));
  await expect(toast).toContainText('made with a newer version of Volti and cannot be read');
  await importing(JSON.stringify(file).slice(0, 80));
  await expect(toast).toContainText('not a Volti markings file, or it is incomplete');
  expect((await stored(page)).annotations).toEqual(after.annotations);
});

test('editing pages moves the markings with them, and survives storage running out', async ({ page }) => {
  await openScore(page);
  await mark(page, 2, [stamp('mine')]);
  await page.reload();
  await ready(page);
  const before = await stored(page);
  const edit = async () => {
    await page.getByRole('button', { name: /Show all pages/ }).click();
    await page.getByRole('button', { name: 'Edit pages' }).click();
    await page.getByRole('button', { name: 'Page 1', exact: true }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('button', { name: 'Save pages' }).click();
  };
  // The PDF still fits, the record of the score does not.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'scores') throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await edit();
  await expect(page.locator('.toast span')).toBeVisible();
  expect(await stored(page)).toEqual(before);
  await expect(page.locator('.toast')).toContainText('nothing was changed');

  await page.reload();
  await ready(page);
  await edit();
  await expect(page.locator('.toast')).toContainText('Pages saved.');
  const after = await stored(page);
  expect(after.scores[0]).toMatchObject({ pageCount: 23, rev: 1 });
  expect(after.annotations).toEqual([{ scoreId: before.scores[0].id, page: 1, items: [{ ...stamp('mine'), id: expect.any(String) }] }]);
  await page.getByRole('button', { name: 'Close page overview' }).click();
  await ready(page);
  await expect(page.locator('.stage .ink-main > g')).toHaveCount(1);
});

test('a score with a damaged marking still exports, without that marking', async ({ page }) => {
  await openScore(page);
  await mark(page, 1, [stamp('good'), damaged, unknown]);
  await page.reload();
  await ready(page);
  await page.getByRole('button', { name: 'View options and export' }).click();
  await page.locator('.menu-item', { hasText: 'Export annotated' }).click();
  const download = page.waitForEvent('download');
  await page.locator('.menu-export > button', { hasText: 'All' }).click();
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.load(await readFile(await (await download).path()));
  expect(pdf.getPageCount()).toBe(24);
});
