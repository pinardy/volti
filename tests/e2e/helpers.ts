import { expect, test as base, type CDPSession, type Locator, type Page } from '@playwright/test';
import { PDFDocument, rgb } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Item, Score } from '../../src/types';

/** 24 pages of made-up music, "Suite No. 1" to "Suite No. 24". */
export const SCORE = fixture('score');

export type Point = [number, number];
/** A PDF made by a test, as the file chooser takes it. */
export type MadeFile = { name: string; mimeType: string; buffer: Buffer };

/** The path of a PDF in tests/fixtures. */
export function fixture(name: string) {
  return fileURLToPath(new URL(`../fixtures/${name}.pdf`, import.meta.url));
}

/** A phone, a tablet on its side, and (the usual one) a tablet held upright. */
export const PHONE = { width: 390, height: 780 };
export const LANDSCAPE = { width: 1180, height: 820 };

/** A test fails when the page throws, unless it expects that and empties this list itself. */
export const test = base.extend<{ pageErrors: string[]; strictConsole: boolean; cdp: CDPSession }>({
  /** Also fail on errors in the console, where everything is expected to go well. */
  strictConsole: [false, { option: true }],
  pageErrors: [
    async ({ page, strictConsole }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      if (strictConsole) page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await use(errors);
      expect(errors, 'uncaught errors in the page').toEqual([]);
    },
    { auto: true },
  ],
  /** For a stylus and for several fingers at once, which Playwright has no calls for. */
  cdp: async ({ page }, provide) => {
    await provide(await page.context().newCDPSession(page));
  },
});
export { expect };

export async function ready(page: Page) {
  await page.waitForSelector('.stage .sheet[data-state="ready"]');
}

/** Start with an empty library, add a PDF, and close the hint shown the first time. */
export async function openScore(page: Page, file: string | MadeFile = SCORE) {
  await page.goto('./');
  await addPdfs(page, file);
  await ready(page);
  const hint = page.locator('.gesture-hint button');
  if (await hint.count()) await hint.click();
  await expect(hint).toHaveCount(0);
}

/** Choose PDFs with whichever "Add PDFs" button is showing. */
export async function addPdfs(page: Page, files: string | MadeFile | string[] | MadeFile[]) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /Add PDFs/ }).first().click();
  await (await chooser).setFiles(files);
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
export async function penStroke(cdp: CDPSession, points: Point[]) {
  await pen(cdp, 'down', points[0]);
  for (const p of points.slice(1)) await pen(cdp, 'move', p);
  await pen(cdp, 'up', points[points.length - 1]);
}

/** Fingers on the screen: one or more points for each event, none for the last. */
export const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id, radiusX: 8, radiusY: 8 })) });

/** One report from a stylus. `hover` is above the page, without touching it. */
export const pen = (cdp: CDPSession, what: 'down' | 'move' | 'up' | 'hover', [x, y]: Point, force = 0.5) =>
  cdp.send('Input.dispatchMouseEvent', {
    type: what === 'down' ? 'mousePressed' : what === 'up' ? 'mouseReleased' : 'mouseMoved',
    x,
    y,
    button: what === 'hover' ? 'none' : 'left',
    buttons: what === 'down' || what === 'move' ? 1 : 0,
    clickCount: what === 'hover' ? 0 : 1,
    pointerType: 'pen',
    force,
  });

/** A stylus stroke that is held still at its end for as long as it takes (until `then` is through) before it lifts at `last`. */
export async function penHeld(cdp: CDPSession, points: Point[], then: () => Promise<unknown>, last = points[points.length - 1]) {
  await pen(cdp, 'down', points[0]);
  for (const p of points.slice(1)) await pen(cdp, 'move', p);
  await then();
  await pen(cdp, 'up', last);
}

/** Press a finger on the page for as long as it takes to flag a spot (600 ms). */
export async function pressAndHold(page: Page, cdp: CDPSession, at: Point) {
  await touch(cdp, 'touchStart', [at]);
  await page.waitForTimeout(750);
  await touch(cdp, 'touchEnd', []);
}

/** Several fingers tapping together, landing one after the other as they do. */
export async function tapWith(cdp: CDPSession, fingers: Point[]) {
  for (let n = 1; n <= fingers.length; n++) await touch(cdp, 'touchStart', fingers.slice(0, n));
  await touch(cdp, 'touchEnd', []);
}

/** A straight line drawn by an unsteady hand. */
export const line = ([x0, y0]: Point, [x1, y1]: Point, steps = 30, wobble = 1): Point[] =>
  Array.from({ length: steps + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / steps + Math.sin(i / 3) * wobble, y0 + ((y1 - y0) * i) / steps + Math.cos(i / 4) * wobble]);

/** A circle drawn by an unsteady hand, a little more than once round. */
export const circle = (cx: number, cy: number, rx: number, ry: number): Point[] =>
  Array.from({ length: 61 }, (_, i) => {
    const a = (i / 60) * 1.02 * 2 * Math.PI;
    return [cx + rx * Math.cos(a) + Math.sin(i), cy + ry * Math.sin(a) + Math.cos(i * 1.3)];
  });

/** The numbers in a path. */
export const numbers = (d: string) => (d.match(/-?[\d.]+/g) ?? []).map(Number);

/** A ruled line is a path of just two points; anything drawn freehand has many more, and curves. */
export const RULED = /^M[-\d. ]+L[-\d. ]+$/;

/** Pen strokes and shapes on the pages on screen, in the order they were made. */
export const strokes = (page: Page) => page.locator('.stage .ink-main > path:not(.marquee)');
/** Highlighter strokes. */
export const highlights = (page: Page) => page.locator('.stage .ink-highlight > path');

export const attributes = (paths: Locator, name: string) => paths.evaluateAll((all, name) => all.map((p) => p.getAttribute(name)), name);

/** The tool with this name on the palette, when it is the one in hand. */
export const inHand = (page: Page, name: string) => page.locator(`.palette [aria-label^="${name}"][aria-pressed="true"]`);

/** Take a tool by its key, which also starts annotating. */
export async function take(page: Page, key: string) {
  await page.keyboard.press(key);
  await expect(page.locator('.palette .icon-btn.is-on').first()).toHaveAttribute('aria-keyshortcuts', key.toUpperCase());
}

export async function stopAnnotating(page: Page) {
  // The first Escape may only let go of a selection.
  await expect(async () => {
    if (await page.locator('.palette').count()) await page.keyboard.press('Escape');
    await expect(page.locator('.palette')).toHaveCount(0, { timeout: 300 });
  }).toPass();
}

/** The score as it is saved on the device. */
export const storedScore = async (page: Page) => (await stored(page)).scores[0];
/** The markings saved for a page. */
export const storedItems = async (page: Page, n: number) => (await stored(page)).annotations.find((a) => a.page === n)?.items ?? [];

export const onPage = (page: Page, shown: string) => expect.poll(() => pagesShown(page), { message: `page ${shown} on screen` }).toBe(shown);

/** Press a page key and wait for the pages it leads to. */
export async function turn(page: Page, key: string, shown: string) {
  await page.keyboard.press(key);
  await onPage(page, shown);
}

/** Bring back the bars, which hide when a page turns. Also stops annotating. */
export async function showBars(page: Page) {
  await expect(async () => {
    if (await page.locator('.app.bars-off').count()) await page.keyboard.press('Escape');
    await expect(page.locator('.app.bars-off')).toHaveCount(0, { timeout: 300 });
  }).toPass();
}

export async function openMenu(page: Page) {
  await showBars(page);
  await page.getByRole('button', { name: 'View options and export' }).click();
  await expect(page.locator('.menu')).toBeVisible();
}

export async function closeMenu(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu')).toHaveCount(0);
}

/** On a phone, most settings are a level further into the menu. */
async function deeperFor(page: Page, item: Locator) {
  if (!(await item.isVisible())) await page.locator('.menu').getByRole('menuitem', { name: 'More settings' }).click();
}

/** Choose something in the menu that has a line of its own, such as "Magnifying glass". It closes the menu, unless it is a switch. */
export async function menuItem(page: Page, name: string) {
  await openMenu(page);
  const item = page.locator('.menu .menu-item', { hasText: new RegExp(`^${name}`) });
  await deeperFor(page, item);
  await item.click();
}

/** Turn one of the menu's switches on or off. */
export async function toggleSetting(page: Page, name: string) {
  await menuItem(page, name);
  await closeMenu(page);
}

/** Choose the layout, the page colour and so on. */
export async function chooseSetting(page: Page, group: string, name: string) {
  await openMenu(page);
  const choice = page.getByRole('radiogroup', { name: group }).getByRole('radio', { name, exact: true });
  await deeperFor(page, choice);
  await choice.click();
  await expect(choice).toBeChecked();
  await closeMenu(page);
}

export async function exportPdf(page: Page, pages: 'all' | 'current') {
  await menuItem(page, 'Export annotated PDF');
  const download = page.waitForEvent('download');
  if (pages === 'all') await page.getByRole('button', { name: 'All 24 pages' }).click();
  else await page.locator('.menu-export').getByRole('button', { name: 'Export', exact: true }).click();
  const file = await download;
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

export const toast = (page: Page) => page.locator('.toast');

/** A score that is only pictures, with no text in it: a scan, as far as searching goes. */
export async function scan(name = 'scan', pages = 2): Promise<MadeFile> {
  const doc = await PDFDocument.create();
  for (let p = 0; p < pages; p++) {
    const page = doc.addPage([595, 842]);
    for (let y = 100; y < 800; y += 60) for (let l = 0; l < 5; l++) page.drawLine({ start: { x: 40, y: y + l * 6 }, end: { x: 555 - p * 20, y: y + l * 6 }, thickness: 0.6, color: rgb(0, 0, 0) });
  }
  return { name: `${name}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) };
}

/** A page on screen: its canvas in pixels, and how many dark ones are in its top sixth, to tell drawn from blank and one page from another. */
export const picture = (page: Page, n: number) =>
  page.evaluate((n) => {
    const sheet = [...document.querySelectorAll<HTMLElement>(`.stage > .viewer .sheet[data-page="${n}"]`)].find((s) => !s.closest('.carried'));
    const canvas = sheet?.querySelector('canvas');
    if (!canvas?.width || sheet?.dataset.state !== 'ready') return null;
    const { data } = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, Math.floor(canvas.height / 6));
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 128) dark++;
    return { width: canvas.width, height: canvas.height, dark };
  }, n);

/** Wait for a page to be drawn, with music on it. */
export async function drawn(page: Page, n: number) {
  await expect.poll(async () => (await picture(page, n))?.dark ?? 0, { message: `page ${n} drawn` }).toBeGreaterThan(1000);
  return (await picture(page, n))!;
}
