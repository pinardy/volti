import { expect, test as base, type CDPSession, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import type { Item, Score } from '../../src/types';

/** 24 pages of made-up music, "Suite No. 1" to "Suite No. 24". */
export const SCORE = fileURLToPath(new URL('../fixtures/score.pdf', import.meta.url));

/** A test fails when the page throws, unless it expects that and empties this list itself. */
export const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await use(errors);
      expect(errors, 'uncaught errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export async function ready(page: Page) {
  await page.waitForSelector('.stage .sheet[data-state="ready"]');
}

/** Start with an empty library, add a PDF, and close the hint shown the first time. */
export async function openScore(page: Page, file = SCORE) {
  await page.goto('./');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /Add PDFs/ }).first().click();
  await (await chooser).setFiles(file);
  await ready(page);
  const hint = page.locator('.gesture-hint button');
  if (await hint.count()) await hint.click();
  await expect(hint).toHaveCount(0);
}

/** What is saved on the device, not what is in memory. */
export const stored = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const q = indexedDB.open('leggio');
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error as Error);
    });
    const all = <T,>(name: string) =>
      new Promise<T[]>((resolve) => {
        const q = db.transaction(name).objectStore(name).getAll();
        q.onsuccess = () => resolve(q.result as T[]);
      });
    const result = { scores: await all<Score>('scores'), annotations: await all<{ scoreId: string; page: number; items: Item[] }>('annotations') };
    db.close();
    return result;
  });

/** The pages on screen, such as "3" or "3,4". Bars brought forward from another page do not count. */
export const pagesShown = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.stage .viewer .sheet')].filter((s) => !s.closest('.carried')).map((s) => s.dataset.page).join());

export async function drag(page: Page, from: [number, number], to: [number, number]) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 10 });
  await page.mouse.up();
}

/** A stylus: `points` from the first contact to where it lifts. */
export async function penStroke(cdp: CDPSession, points: [number, number][]) {
  const send = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', [x, y]: [number, number]) =>
    cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'pen', force: 0.5 });
  await send('mousePressed', points[0]);
  for (const p of points.slice(1)) await send('mouseMoved', p);
  await send('mouseReleased', points[points.length - 1]);
}

/** Fingers on the screen: one or more points for each event, none for the last. */
export const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: [number, number][]) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id, radiusX: 8, radiusY: 8 })) });
