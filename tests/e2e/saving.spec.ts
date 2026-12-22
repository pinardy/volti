import type { Page } from '@playwright/test';
import { drag, expect, openScore, pagesShown, ready, stored, test } from './helpers';

const lines = (page: Page) => page.locator('.stage .ink-main path');
const toast = (page: Page) => page.locator('.toast');
const count = async (page: Page, n = 1) => (await stored(page)).annotations.find((a) => a.page === n)?.items.length ?? 0;
const draw = (page: Page, y: number) => drag(page, [200, y], [400, y + 20]);
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true }).click();

/** Another window on the same library. */
async function another(page: Page, errors: string[]) {
  const other = await page.context().newPage();
  other.on('pageerror', (e) => errors.push(e.message));
  await other.goto('./');
  await ready(other);
  return other;
}

/** Make the device full for markings, or no longer. */
const fill = (page: Page, full: boolean) =>
  page.evaluate((on) => {
    const w = window as unknown as { full: boolean; patched?: boolean };
    w.full = on;
    if (w.patched) return;
    w.patched = true;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (w.full && this.name === 'annotations') throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    };
  }, full);

test('says once that markings are not saved, and saves them when there is room again', async ({ page }) => {
  await openScore(page);
  await fill(page, true);
  await page.evaluate(() => {
    const w = window as unknown as { said: string[] };
    w.said = [];
    new MutationObserver((changes) => {
      for (const c of changes) c.addedNodes.forEach((n) => w.said.push(n.textContent ?? ''));
    }).observe(document.querySelector('.toast')!, { childList: true });
  });
  await page.keyboard.press('p');
  await draw(page, 300);
  await expect(toast(page)).toContainText('This device is full');
  await draw(page, 400);
  await draw(page, 500);
  await page.waitForTimeout(2500);
  await expect(lines(page)).toHaveCount(3);
  expect(await count(page)).toBe(0);
  await fill(page, false);
  await draw(page, 600);
  await expect.poll(() => count(page)).toBe(4);
  await expect(toast(page)).toContainText('Everything is saved again');
  const said = await page.evaluate(() => (window as unknown as { said: string[] }).said);
  expect(said.filter((text) => text.includes('full'))).toHaveLength(1);
  await page.reload();
  await ready(page);
  await expect(lines(page)).toHaveCount(4);
});

test('marking a page in two windows keeps both, and shows both', async ({ page, pageErrors }) => {
  await openScore(page);
  const other = await another(page, pageErrors);
  await page.keyboard.press('p');
  await draw(page, 400);
  await expect(lines(other)).toHaveCount(1);
  await other.keyboard.press('p');
  await draw(other, 600);
  await expect(lines(page)).toHaveCount(2);
  expect(await count(page)).toBe(2);
});

test('undo in one window leaves the other’s markings', async ({ page, pageErrors }) => {
  await openScore(page);
  const other = await another(page, pageErrors);
  await page.keyboard.press('p');
  await other.keyboard.press('p');
  await draw(page, 300);
  await expect(lines(other)).toHaveCount(1);
  const [first] = (await stored(page)).annotations[0].items;
  await draw(other, 400);
  await expect(lines(page)).toHaveCount(2);
  await undo(page);
  await expect(lines(page)).toHaveCount(1);
  await expect(lines(other)).toHaveCount(1);
  expect((await stored(page)).annotations[0].items.map((i) => i.id)).not.toContain(first.id);
  // The other window's own mark is still its to undo, and the first can be made again.
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(lines(other)).toHaveCount(2);
  await undo(other);
  await expect(lines(page)).toHaveCount(1);
  expect(await count(page)).toBe(1);
});

test('erasing goes on undisturbed while the other window draws', async ({ page, pageErrors }) => {
  await openScore(page);
  const other = await another(page, pageErrors);
  await page.keyboard.press('p');
  await draw(page, 300);
  await expect(lines(other)).toHaveCount(1);
  await page.keyboard.press('e');
  await page.mouse.move(300, 250);
  await page.mouse.down();
  await page.mouse.move(300, 340, { steps: 10 });
  await expect(lines(page)).toHaveCount(0);
  await other.keyboard.press('p');
  await draw(other, 600);
  await expect.poll(() => count(page)).toBe(2);
  await page.mouse.move(300, 350);
  await page.mouse.up();
  await expect(lines(page)).toHaveCount(1);
  await expect(lines(other)).toHaveCount(1);
  expect(await count(page)).toBe(1);
});

test('each window keeps its own page, also after a reload', async ({ page, pageErrors }) => {
  await openScore(page);
  const other = await another(page, pageErrors);
  for (const n of ['2', '3', '4']) {
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => pagesShown(page)).toBe(n);
  }
  await expect.poll(async () => (await stored(page)).scores[0].lastPage).toBe(4);
  await other.waitForTimeout(300);
  expect(await pagesShown(other)).toBe('1');
  await other.keyboard.press('ArrowRight');
  await expect.poll(() => pagesShown(other)).toBe('2');
  await expect.poll(async () => (await stored(page)).scores[0].lastPage).toBe(2);
  expect(await pagesShown(page)).toBe('4');
  await page.reload();
  await ready(page);
  expect(await pagesShown(page)).toBe('4');
});

test('a score deleted in one window closes in the other', async ({ page, pageErrors }) => {
  await openScore(page);
  const other = await another(page, pageErrors);
  await page.getByRole('button', { name: 'Library', exact: true }).first().click();
  await page.getByRole('button', { name: /^Details of/ }).click();
  await page.getByRole('button', { name: /^Delete/ }).click();
  await expect(toast(page)).toContainText('Deleted');
  await expect(page.locator('.stage .viewer .sheet')).toHaveCount(0);
  await expect(other.locator('.stage .viewer .sheet').first()).toBeVisible();
  // It can be brought back for a few seconds. Only then is it gone.
  await expect(other.locator('.stage .viewer .sheet')).toHaveCount(0, { timeout: 12_000 });
  expect((await stored(page)).scores).toEqual([]);
});

test('drawing before the stored markings have been read keeps them', async ({ page }) => {
  await openScore(page);
  await page.keyboard.press('p');
  await draw(page, 300);
  await expect.poll(() => count(page)).toBe(1);
  // Reading a page on its own takes a while, as it can on a busy tablet.
  await page.addInitScript(() => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (...args) {
      const request = get.apply(this, args);
      if (this.name !== 'annotations') return request;
      const listen = request.addEventListener.bind(request) as (type: string, f: (e: Event) => void, o?: unknown) => void;
      request.addEventListener = (type: string, f: unknown, o?: unknown) => listen(type, (e) => (type === 'success' ? void setTimeout(() => (f as (e: Event) => void)(e), 1500) : (f as (e: Event) => void)(e)), o);
      return request;
    };
  });
  await page.reload();
  await ready(page);
  await page.keyboard.press('p');
  await expect(lines(page)).toHaveCount(0);
  await draw(page, 600);
  await expect(lines(page)).toHaveCount(2);
  await expect.poll(() => count(page)).toBe(2);
  await undo(page);
  await expect(lines(page)).toHaveCount(1);
  await expect.poll(() => count(page)).toBe(1);
  await page.waitForTimeout(1800);
  await expect(lines(page)).toHaveCount(1);
});

test('stored markings are kept when reading them fails', async ({ page }) => {
  await openScore(page);
  await page.keyboard.press('p');
  await draw(page, 300);
  await expect.poll(() => count(page)).toBe(1);
  await page.addInitScript(() => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (...args) {
      if (this.name === 'annotations') throw new DOMException('no', 'UnknownError');
      return get.apply(this, args);
    };
  });
  await page.reload();
  await ready(page);
  await page.keyboard.press('p');
  await draw(page, 600);
  await expect.poll(() => count(page)).toBe(2);
  await expect(lines(page)).toHaveCount(2);
});

test('pages taken out in one window are gone in the other, with their markings', async ({ page, pageErrors }) => {
  await openScore(page);
  await page.keyboard.press('p');
  await draw(page, 300);
  await expect.poll(() => count(page)).toBe(1);
  const other = await another(page, pageErrors);
  await expect(lines(other)).toHaveCount(1);
  // Not annotating, so with the bars that lead to it.
  await other.getByRole('button', { name: /Show all pages/ }).click();
  await other.getByRole('button', { name: 'Edit pages' }).click();
  await other.locator('.thumb').first().click();
  await other.getByRole('toolbar', { name: 'Edit pages' }).getByRole('button', { name: 'Delete' }).click();
  await other.getByRole('button', { name: 'Save pages' }).click();
  await expect(toast(other)).toContainText('Pages saved');
  await expect(lines(page)).toHaveCount(0);
  await expect.poll(async () => (await stored(page)).scores[0].pageCount).toBe(23);
  await ready(page);
  await draw(page, 600);
  await expect(lines(page)).toHaveCount(1);
  await expect(lines(other)).toHaveCount(1);
  expect(await count(page)).toBe(1);
});

test('what could not be saved before Volti was closed is there the next time', async ({ page }) => {
  await openScore(page);
  await page.keyboard.press('p');
  await draw(page, 300);
  await expect.poll(() => count(page)).toBe(1);
  await fill(page, true);
  await draw(page, 400);
  await draw(page, 500);
  await undo(page);
  await expect(lines(page)).toHaveCount(2);
  expect(await count(page)).toBe(1);
  // The device has room again after the restart.
  await page.reload();
  await ready(page);
  await expect(lines(page)).toHaveCount(2);
  await expect.poll(() => count(page)).toBe(2);
  // Used once, so that it cannot come back over what is done from here on.
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('volti-unsaved')))).toEqual([]);
});

test('a marking made in the very moment of closing is kept', async ({ page }) => {
  await openScore(page);
  await page.keyboard.press('p');
  for (let n = 1; n <= 6; n++) {
    await page.evaluate(() => window.addEventListener('pointerup', () => setTimeout(() => location.reload()), { once: true, capture: true }));
    const loaded = page.waitForEvent('load');
    await draw(page, 200 + n * 60);
    await loaded;
    await ready(page);
    await expect(lines(page)).toHaveCount(n);
    await page.keyboard.press('p');
  }
});
