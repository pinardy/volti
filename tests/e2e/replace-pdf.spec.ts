import type { Page } from '@playwright/test';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { StrokeItem } from '../../src/types';
import { addPdfs, drag, drawn, expect, fixture, onPage, openScore, picture, pressAndHold, ready, showBars, stopAnnotating, stored, strokes, test, toast, turn, type MadeFile } from './helpers';

/**
 * A part with staves and a line of text on every page. The corrected copy says so, and has a black band
 * across the top of each page that the first print has not: that is how a test tells which file is on screen.
 */
async function part(name: string, { pages = 4, w = 595, h = 842, corrected = false, band = (_page: number) => corrected } = {}): Promise<MadeFile> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const [kx, ky] = [w / 595, h / 842];
  for (let p = 1; p <= pages; p++) {
    const page = doc.addPage([w, h]);
    for (let y = 100; y < 700; y += 60) for (let l = 0; l < 5; l++) page.drawLine({ start: { x: 40 * kx, y: (y + l * 6) * ky }, end: { x: 555 * kx, y: (y + l * 6) * ky }, thickness: 0.6, color: rgb(0, 0, 0) });
    page.drawText(`${corrected ? 'Corrected' : 'Printed'} page ${p}`, { x: 40 * kx, y: 750 * ky, size: 14 * kx, font });
    page.drawRectangle({ x: 40 * kx, y: 800 * ky, width: (band(p) ? 515 : 100) * kx, height: (band(p) ? 30 : 10) * ky, color: rgb(0, 0, 0) });
  }
  return { name: `${name}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) };
}

const library = (page: Page) => page.getByRole('complementary', { name: 'Library' });
const question = (page: Page) => page.getByRole('alertdialog', { name: 'Replace the PDF' });
const password = (page: Page) => page.getByRole('dialog', { name: 'Password needed' });
const flags = (page: Page) => page.locator('.stage .flag');
const REPLACED = 'PDF replaced. Your markings are where they were.';

/** The details of a score, in the library. */
async function openDetails(page: Page, name = 'Suite') {
  await showBars(page);
  if (!(await library(page).count())) await page.getByRole('button', { name: 'Library', exact: true }).first().click();
  await library(page).getByRole('button', { name: `More for ${name}`, exact: true }).click();
  await library(page).getByRole('menuitem', { name: /^Edit details/ }).click();
}
const closeLibrary = async (page: Page) => {
  await library(page).getByRole('button', { name: 'Close library' }).click();
  await expect(library(page)).toHaveCount(0);
};
/** Choose the file that is to take the score's place. */
async function choose(page: Page, file: string | MadeFile) {
  const chooser = page.waitForEvent('filechooser');
  await library(page).getByRole('button', { name: 'Replace the PDF…' }).click();
  await (await chooser).setFiles(file);
}
async function replace(page: Page, file: string | MadeFile, name = 'Suite') {
  await openDetails(page, name);
  await choose(page, file);
}

/** The PDFs kept on the device, byte for byte, in the order of their scores. */
const storedFiles = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const q = indexedDB.open('leggio');
      q.onsuccess = () => resolve(q.result);
    });
    const files = await new Promise<ArrayBuffer[]>((resolve) => {
      const q = db.transaction('files').objectStore('files').getAll();
      q.onsuccess = () => resolve(q.result as ArrayBuffer[]);
    });
    db.close();
    return files.map((f) => [...new Uint8Array(f)]);
  });
const bytes = (file: MadeFile) => [...file.buffer];
/** Everything that is kept: records, markings and files. */
const everything = async (page: Page) => ({ ...(await stored(page)), files: await storedFiles(page) });

/** A line drawn with the pen on the page on screen, from the left of the middle to the right. */
async function drawLine(page: Page) {
  await page.keyboard.press('p');
  await drag(page, [200, 400], [400, 420]);
  await expect(strokes(page)).toHaveCount(1);
  await stopAnnotating(page);
  await expect.poll(async () => (await stored(page)).annotations.length).toBe(1);
}
const line = async (page: Page) => (await stored(page)).annotations[0].items[0] as StrokeItem;
/** Where the line is on its page, as fractions of the page's width and height. */
const spot = (page: Page) =>
  strokes(page)
    .first()
    .evaluate((path) => {
      const sheet = path.closest('.sheet')!.getBoundingClientRect();
      const box = path.getBoundingClientRect();
      return [(box.x - sheet.x) / sheet.width, (box.y - sheet.y) / sheet.height, box.width / sheet.width, box.height / sheet.height];
    });
const near = (a: number[], b: number[], by: number) => a.forEach((n, i) => expect(Math.abs(n - b[i]), `${a.join()} is near ${b.join()}`).toBeLessThan(by));

async function find(page: Page, words: string) {
  await page.keyboard.press('Control+f');
  await page.getByRole('searchbox', { name: 'Find in this score' }).fill(words);
}
const matches = (page: Page) => page.locator('.drawer [role=status]');
/** How much black is at the top of a page on screen: little on the first print, a lot on a corrected copy. Nothing while the page is being drawn. */
const blackAtTop = async (page: Page, n: number) => (await picture(page, n))?.dark ?? 0;

test('a corrected copy takes the place of a score, which keeps what was marked on it and where it was open', async ({ page, cdp }) => {
  const corrected = await part('Suite corrected', { corrected: true });
  await openScore(page, await part('Suite'));
  await turn(page, 'ArrowRight', '2');
  await drawLine(page);
  await pressAndHold(page, cdp, [300, 600]);
  await expect(flags(page)).toHaveCount(1);
  await showBars(page);
  await page.getByRole('button', { name: 'Bookmarks and jump links' }).click();
  await page.getByRole('button', { name: 'Bookmark page 2' }).click();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await stored(page)).scores[0]).toMatchObject({ bookmarks: [{ page: 2 }], flags: [{ page: 2 }], lastPage: 2 });
  // The words of the first print have been read, and its cover drawn.
  await find(page, 'printed');
  await expect(matches(page)).toHaveText('4 matches');
  await page.keyboard.press('Escape');
  const before = await stored(page);
  const first = await drawn(page, 2);
  await showBars(page);
  await page.getByRole('button', { name: 'Library', exact: true }).first().click();
  const cover = await library(page).locator('.cover img').getAttribute('src');
  const tabs = await page.locator('.tab').allTextContents();

  await replace(page, corrected);
  await expect(toast(page)).toContainText(REPLACED);
  await expect(toast(page).getByRole('button', { name: 'Undo' })).toBeVisible();
  await expect(library(page).locator('.details-form')).toContainText('4 pages');
  const after = await everything(page);
  expect(after.scores).toEqual([{ ...before.scores[0], bytes: corrected.buffer.length, rev: 1 }]);
  expect(after.annotations).toEqual(before.annotations);
  expect(after.files).toEqual([bytes(corrected)]);

  // The new pages are on screen, at the page it was open at, with the line and the flag on them.
  await library(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.poll(() => library(page).locator('.cover img').getAttribute('src')).not.toBe(cover);
  await closeLibrary(page);
  await onPage(page, '2');
  await expect.poll(() => blackAtTop(page, 2)).toBeGreaterThan(first.dark * 3);
  await expect(strokes(page)).toHaveCount(1);
  await expect(flags(page)).toHaveCount(1);
  expect(await page.locator('.tab').allTextContents()).toEqual(tabs);
  // Find reads the new words.
  await find(page, 'corrected');
  await expect(matches(page)).toHaveText('4 matches');
  await find(page, 'printed');
  await expect(matches(page)).toContainText('is not in this score');
});

test('Undo puts the old PDF back exactly', async ({ page }) => {
  const first = await part('Suite');
  await openScore(page, first);
  await drawLine(page);
  const before = await everything(page);
  const printed = await drawn(page, 1);
  await replace(page, await part('Suite corrected', { corrected: true }));
  await expect(toast(page)).toContainText(REPLACED);
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(toast(page)).toContainText('The old PDF is back, with your markings as they were.');
  const after = await everything(page);
  expect(after.files).toEqual([bytes(first)]);
  // A revision further on: pictures of the pages in between are not used again.
  expect(after.scores).toEqual([{ ...before.scores[0], rev: 2 }]);
  expect(after.annotations).toEqual(before.annotations);
  await closeLibrary(page);
  await expect.poll(async () => (await blackAtTop(page, 1)) || Infinity).toBeLessThan(printed.dark * 2);
  await expect(strokes(page)).toHaveCount(1);
  // The chance is taken with the message.
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
});

test('Replace the PDF in the menu of a score does it without opening the details to edit', async ({ page }) => {
  await openScore(page, await part('Suite'));
  const before = await everything(page);
  /** By the three dots of the score, and not through its details. */
  const fromMenu = async (file: MadeFile) => {
    const chooser = page.waitForEvent('filechooser');
    await library(page).getByRole('button', { name: 'More for Suite', exact: true }).click();
    await library(page).getByRole('menuitem', { name: /^Replace the PDF…/ }).click();
    await (await chooser).setFiles(file);
  };
  await showBars(page);
  await page.getByRole('button', { name: 'Library', exact: true }).first().click();

  // Another number of pages is asked about where the score is, and Cancel leaves everything as it was.
  const longer = await part('Suite with coda', { pages: 6, corrected: true });
  await fromMenu(longer);
  await expect(question(page)).toContainText('The new PDF has 6 pages and this score has 4.');
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(library(page).locator('.details-form')).toHaveCount(0);
  expect(await everything(page)).toEqual(before);

  // The same number of pages: replaced at once, and the score is back in its place in the library.
  const corrected = await part('Suite corrected', { corrected: true });
  await fromMenu(corrected);
  await expect(toast(page)).toContainText(REPLACED);
  await expect(library(page).locator('.details-form')).toHaveCount(0);
  await expect(library(page).getByRole('button', { name: 'More for Suite', exact: true })).toBeVisible();
  expect(await storedFiles(page)).toEqual([bytes(corrected)]);
});

test('a longer PDF is asked about first, and keeps every marking on its page', async ({ page }) => {
  await openScore(page, await part('Suite'));
  await drawLine(page);
  const before = await everything(page);
  const longer = await part('Suite with coda', { pages: 6, corrected: true });
  await replace(page, longer);
  await expect(question(page)).toHaveText(/^The new PDF has 6 pages and this score has 4\. Markings stay on the same page numbers\.ReplaceCancel$/);
  // Nothing has happened yet, and nothing does on Cancel.
  expect(await everything(page)).toEqual(before);
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(question(page)).toHaveCount(0);
  expect(await everything(page)).toEqual(before);

  await choose(page, longer);
  await question(page).getByRole('button', { name: 'Replace' }).click();
  await expect(toast(page)).toContainText('PDF replaced. It has 6 pages now, with your markings on the same page numbers.');
  const after = await everything(page);
  expect(after.scores).toEqual([{ ...before.scores[0], pageCount: 6, bytes: longer.buffer.length, rev: 1 }]);
  expect(after.annotations).toEqual(before.annotations);
  await closeLibrary(page);
  await expect(strokes(page)).toHaveCount(1);
  await turn(page, 'End', '6');
  await drawn(page, 6);
});

test('a shorter PDF says which pages of markings go, and Undo brings them back', async ({ page, cdp }) => {
  await openScore(page, await part('Suite'));
  await drawLine(page);
  // A flag on page 3, a bookmark on page 4, and a line there too.
  await turn(page, 'ArrowRight', '2');
  await turn(page, 'ArrowRight', '3');
  await pressAndHold(page, cdp, [300, 600]);
  await expect(flags(page)).toHaveCount(1);
  await turn(page, 'ArrowRight', '4');
  await page.keyboard.press('p');
  await drag(page, [200, 500], [400, 520]);
  await stopAnnotating(page);
  await showBars(page);
  await page.getByRole('button', { name: 'Bookmarks and jump links' }).click();
  await page.getByRole('button', { name: 'Bookmark page 4' }).click();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await stored(page)).scores[0]).toMatchObject({ bookmarks: [{ page: 4 }], flags: [{ page: 3 }], lastPage: 4 });
  await expect.poll(async () => (await stored(page)).annotations.map((a) => a.page)).toEqual([1, 4]);
  const before = await everything(page);

  const shorter = await part('Suite cut', { pages: 2, corrected: true });
  await replace(page, shorter);
  await expect(question(page)).toContainText('The new PDF has 2 pages and this score has 4. Markings stay on the same page numbers. Markings on pages 3 and 4 will be removed. 1 bookmark that leads past page 2 will be removed too.');
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  expect(await everything(page)).toEqual(before);

  await choose(page, shorter);
  await question(page).getByRole('button', { name: 'Replace' }).click();
  await expect(toast(page)).toContainText('PDF replaced. It has 2 pages now');
  const after = await everything(page);
  expect(after.scores).toEqual([{ ...before.scores[0], pageCount: 2, lastPage: 2, bytes: shorter.buffer.length, bookmarks: [], flags: [], rev: 1 }]);
  expect(after.annotations).toEqual([before.annotations[0]]);
  // It was open at page 4, which is no more.
  await onPage(page, '2');

  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(toast(page)).toContainText('The old PDF is back');
  const back = await everything(page);
  expect(back.scores).toEqual([{ ...before.scores[0], rev: 2 }]);
  expect(back.annotations).toEqual(before.annotations);
  expect(back.files).toEqual(before.files);
  await closeLibrary(page);
  await turn(page, 'End', '4');
  await expect(strokes(page)).toHaveCount(1);
});

for (const [what, size] of [
  ['twice the size', { w: 1190, h: 1684 }],
  ['another shape', { w: 842, h: 842 }],
] as const) {
  test(`a marking stays over the same spot of a page that is ${what}`, async ({ page, cdp }) => {
    await openScore(page, await part('Suite'));
    await drawLine(page);
    await pressAndHold(page, cdp, [300, 600]);
    await expect.poll(async () => (await stored(page)).scores[0].flags?.length).toBe(1);
    const before = await everything(page);
    const [was, where] = [await line(page), await spot(page)];
    const [sx, sy] = [size.w / 595, size.h / 842];

    await replace(page, await part('Suite rescanned', { ...size, corrected: true }));
    await expect(toast(page)).toContainText(REPLACED);
    const now = await line(page);
    near(now.points, was.points.map((n, i) => n * (i % 2 ? sy : sx)), 0.011);
    near([now.width], [was.width * Math.sqrt(sx * sy)], 0.011);
    const [flag] = (await stored(page)).scores[0].flags!;
    near([flag.x, flag.y], [before.scores[0].flags![0].x * sx, before.scores[0].flags![0].y * sy], 0.011);
    await closeLibrary(page);
    await drawn(page, 1);
    near(await spot(page), where, 0.004);
    await expect(flags(page)).toHaveCount(1);

    // And back, to the very numbers it had.
    await toast(page).getByRole('button', { name: 'Undo' }).click();
    await expect(toast(page)).toContainText('The old PDF is back');
    const back = await everything(page);
    expect(back.annotations).toEqual(before.annotations);
    expect(back.scores).toEqual([{ ...before.scores[0], rev: 2 }]);
    near(await spot(page), where, 0.004);
  });
}

test('a protected PDF asks for its password, and leaves the score alone without it', async ({ page }) => {
  await openScore(page, await part('Suite', { pages: 3 }));
  await drawLine(page);
  const before = await everything(page);
  await replace(page, fixture('locked-aes256'));
  await expect(password(page)).toContainText('locked-aes256');
  await password(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(toast(page)).toContainText('“locked-aes256.pdf” needs its password, so “Suite” is as it was.');
  expect(await everything(page)).toEqual(before);

  await choose(page, fixture('locked-aes256'));
  await password(page).getByRole('textbox', { name: 'Password' }).fill('wrong');
  await page.keyboard.press('Enter');
  await expect(password(page).getByRole('alert')).toContainText('does not open it');
  await password(page).getByRole('textbox', { name: 'Password' }).fill('open sesame');
  await page.keyboard.press('Enter');
  await expect(toast(page)).toContainText(REPLACED);
  const after = await everything(page);
  expect(after.scores[0]).toMatchObject({ id: before.scores[0].id, name: 'Suite', pageCount: 3, rev: 1 });
  expect(after.annotations).toHaveLength(1);
  // Kept unlocked, as a protected PDF that is added is.
  expect(new TextDecoder('latin1').decode(new Uint8Array(after.files[0]))).not.toContain('/Encrypt');
  await closeLibrary(page);
  await ready(page);
  await expect(strokes(page)).toHaveCount(1);
});

test('a file that is not a PDF, or one there is no room for, leaves the score as it was and says why', async ({ page }) => {
  await openScore(page, await part('Suite'));
  await drawLine(page);
  const before = await everything(page);
  await replace(page, { name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('These are not the notes you are looking for.') });
  await expect(toast(page)).toContainText('“notes.pdf” could not be read as a PDF, so “Suite” is as it was.');
  expect(await everything(page)).toEqual(before);

  // The device is full: the new file does not fit.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'files') throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await choose(page, await part('Suite corrected', { corrected: true }));
  await expect(toast(page)).toContainText('No storage left for “Suite corrected.pdf”, so “Suite” is as it was. Delete some scores and try again.');
  expect(await everything(page)).toEqual(before);
  await closeLibrary(page);
  await expect(strokes(page)).toHaveCount(1);
});

test('a PDF that is in the library already is not put there a second time', async ({ page }) => {
  const [suite, sonata] = [await part('Suite'), await part('Sonata', { pages: 3 })];
  await openScore(page, suite);
  await page.getByRole('button', { name: 'Library', exact: true }).first().click();
  await addPdfs(page, sonata);
  await expect.poll(async () => (await stored(page)).scores.length).toBe(2);
  // Adding it closes the library, which takes a moment.
  await expect(library(page)).toHaveCount(0);
  await ready(page);
  const before = await everything(page);
  await replace(page, sonata);
  await expect(toast(page)).toContainText('That PDF is already in your library as “Sonata”.');
  await choose(page, suite);
  await expect(toast(page)).toContainText('“Suite” has this PDF already.');
  expect(await everything(page)).toEqual(before);

  // Once replaced, the score is known by its new file, and no longer by the old one.
  const corrected = await part('Suite corrected', { corrected: true });
  await choose(page, corrected);
  await expect(toast(page)).toContainText(REPLACED);
  await library(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await replace(page, corrected, 'Sonata');
  await expect(toast(page)).toContainText('That PDF is already in your library as “Suite”.');
  await choose(page, suite);
  await expect(question(page)).toContainText('The new PDF has 4 pages and this score has 3.');
});

test('another window shows the new pages too, with the markings', async ({ page, pageErrors }) => {
  await openScore(page, await part('Suite'));
  await drawLine(page);
  const other = await page.context().newPage();
  other.on('pageerror', (e) => pageErrors.push(e.message));
  await other.goto('./');
  await ready(other);
  await expect(strokes(other)).toHaveCount(1);
  const printed = await drawn(other, 1);
  await find(other, 'printed');
  await expect(matches(other)).toHaveText('4 matches');
  await other.keyboard.press('Escape');

  const longer = await part('Suite corrected', { pages: 5, corrected: true });
  await replace(page, longer);
  await question(page).getByRole('button', { name: 'Replace' }).click();
  await expect(toast(page)).toContainText('PDF replaced');
  await expect.poll(() => blackAtTop(other, 1)).toBeGreaterThan(printed.dark * 3);
  await expect(strokes(other)).toHaveCount(1);
  await expect(other.locator('.page-count')).toHaveAttribute('aria-label', /of 5\./);
  await find(other, 'corrected');
  await expect(matches(other)).toHaveText('5 matches');
  await other.keyboard.press('Escape');

  // And the old ones again when it is undone.
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(toast(page)).toContainText('The old PDF is back');
  await expect.poll(async () => (await blackAtTop(other, 1)) || Infinity).toBeLessThan(printed.dark * 2);
  await expect(other.locator('.page-count')).toHaveAttribute('aria-label', /of 4\./);
  await expect(strokes(other)).toHaveCount(1);
});

test('a reload straight after replacing opens the new PDF with the markings', async ({ page }) => {
  await openScore(page, await part('Suite'));
  await drawLine(page);
  const printed = await drawn(page, 1);
  const corrected = await part('Suite corrected', { corrected: true });
  await replace(page, corrected);
  await expect(toast(page)).toContainText(REPLACED);
  await page.reload();
  await ready(page);
  await expect.poll(() => blackAtTop(page, 1)).toBeGreaterThan(printed.dark * 3);
  await expect(strokes(page)).toHaveCount(1);
  expect(await storedFiles(page)).toEqual([bytes(corrected)]);
  expect((await stored(page)).scores[0]).toMatchObject({ name: 'Suite', pageCount: 4, rev: 1 });
});

test('closing the page while a PDF is being replaced leaves either the old score or the new one, whole', async ({ page }) => {
  const first = await part('Suite');
  const larger = await part('Suite rescanned', { w: 1190, h: 1684, corrected: true });
  await openScore(page, first);
  await drawLine(page);
  // The page goes away while the file is still being read, and then at each step of storing:
  // as the file is put there, then the record, then the markings.
  for (const step of ['reading', 'files', 'scores', 'annotations']) {
    const before = await everything(page);
    const was = before.annotations[0].items[0] as StrokeItem;
    const [next, k] = before.files[0].length === first.buffer.length ? [larger, 2] : [first, 0.5];
    await page.evaluate((step) => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args);
        if (this.name === step) location.reload();
        return request;
      };
    }, step);
    const loaded = page.waitForEvent('load');
    await replace(page, next);
    if (step === 'reading') await page.reload();
    await loaded;
    await ready(page);
    const now = await everything(page);
    if (now.files[0].length === before.files[0].length) expect(now, `as it was, after closing at ${step}`).toEqual(before);
    else {
      // The new file never comes without its record and the markings fitted to it.
      expect(now.files).toEqual([bytes(next)]);
      expect(now.scores).toEqual([{ ...before.scores[0], bytes: next.buffer.length, rev: (before.scores[0].rev ?? 0) + 1 }]);
      near((now.annotations[0].items[0] as StrokeItem).points, was.points.map((n) => n * k), 0.011);
    }
    await expect(strokes(page)).toHaveCount(1);
  }
});

test('pages that are edited are drawn afresh as well, not shown from the pictures of the old ones', async ({ page }) => {
  // Only the first page has the band, and every page is the same size, so a picture kept of one fits another.
  await openScore(page, await part('Suite', { band: (p) => p === 1 }));
  const banded = await drawn(page, 1);
  await showBars(page);
  await page.locator('.page-count').click();
  await page.getByRole('button', { name: 'Edit pages' }).click();
  await page.locator('.overview .thumb').first().click();
  await page.locator('.page-tools').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Save pages' }).click();
  await expect(page.locator('.page-tools')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.overview')).toHaveCount(0);
  await expect.poll(async () => (await blackAtTop(page, 1)) || Infinity).toBeLessThan(banded.dark / 3);
});
