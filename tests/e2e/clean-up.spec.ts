import type { CDPSession, Page } from '@playwright/test';
import { PDFDocument, rgb } from 'pdf-lib';
import { deflateSync, inflateSync } from 'node:zlib';
import { addPdfs, chooseSetting, closeMenu, drag, expect, LANDSCAPE, type MadeFile, menuItem, onPage, openMenu, openScore, PHONE, type Point, ready, stored, storedScore, test, toggleSetting, turn } from './helpers';

type Rgb = [number, number, number];

/** A picture as a PNG file, from its red, green and blue bytes. */
function png(w: number, h: number, pixels: Uint8Array): Buffer {
  const crc = (bytes: Buffer) => {
    let c = ~0;
    for (const byte of bytes) {
      c ^= byte;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return ~c >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rows.set(pixels.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** The pixels of a PNG file, as a screenshot is: eight bits a channel, with or without transparency. */
function pixelsOf(file: Buffer) {
  let [w, h, channels] = [0, 0, 4];
  const parts: Buffer[] = [];
  for (let at = 8; at < file.length; ) {
    const length = file.readUInt32BE(at);
    const type = file.toString('latin1', at + 4, at + 8);
    const data = file.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') [w, h, channels] = [data.readUInt32BE(0), data.readUInt32BE(4), data[9] === 6 ? 4 : 3];
    if (type === 'IDAT') parts.push(data);
    at += length + 12;
  }
  const packed = inflateSync(Buffer.concat(parts));
  const row = w * channels;
  const data = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    const filter = packed[y * (row + 1)];
    for (let i = 0; i < row; i++) {
      const left = i >= channels ? data[y * row + i - channels] : 0;
      const up = y ? data[(y - 1) * row + i] : 0;
      const corner = y && i >= channels ? data[(y - 1) * row + i - channels] : 0;
      const guess = left + up - corner;
      const [dl, du, dc] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
      const add = [0, left, up, (left + up) >> 1, dl <= du && dl <= dc ? left : du <= dc ? up : corner][filter];
      data[y * row + i] = packed[y * (row + 1) + 1 + i] + add;
    }
  }
  return { w, h, channels, data };
}

/** Pixels across a page of the photocopy: 1.5 to a point. */
const [W, H] = [893, 1263];
/** Where to read a poor page, in points: a solid patch of print, clear paper beside it, and (on the page with colour) marks in red and blue. */
const INK: Point = [97, 73];
const PAPER: Point = [197, 73];
const RED: Point = [297, 73];
const BLUE: Point = [397, 73];

/**
 * A page like a photocopy of a photocopy: paper about 190 and print about 90, both grainy, with specks of dirt.
 * `variant` moves the music, so pages can be told apart.
 */
function poorPage(variant: number, colour: boolean): Buffer {
  let seed = 12345 + variant;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const printed = new Uint8Array(W * H);
  const box = (x0: number, y0: number, w: number, h: number) => {
    for (let y = y0; y < y0 + h; y++) printed.fill(1, y * W + x0, y * W + x0 + w);
  };
  for (let staff = 0; staff < 9; staff++) {
    const top = 200 + staff * 110 + variant * 17;
    for (let l = 0; l < 5; l++) box(70, top + l * 12, W - 140, 2);
    for (let n = 0; n < 24; n++) {
      const [cx, cy] = [100 + n * 30, top + ((n * 7 + staff * 3) % 9) * 6];
      for (let y = -5; y <= 5; y++) for (let x = -7; x <= 7; x++) if ((x * x) / 49 + (y * y) / 25 <= 1) printed[(cy + y) * W + cx + x] = 1;
      box(cx + 6, cy - 36, 2, 36);
    }
  }
  box(100, 80, 90, 60);
  const pixels = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    let level = printed[i] ? 90 + Math.round((random() - 0.5) * 12) : 190 + Math.round((random() - 0.5) * 16);
    if (!printed[i] && random() < 0.003) level = 150 + Math.round(random() * 20);
    pixels.fill(level, i * 3, i * 3 + 3);
  }
  const fill = (x0: number, y0: number, w: number, h: number, c: Rgb) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) pixels.set(c, (y * W + x) * 3);
  };
  if (colour) fill(400, 80, 90, 60, [200, 45, 40]);
  if (colour) fill(550, 80, 90, 60, [50, 75, 190]);
  return png(W, H, pixels);
}

/** A faint copy of three pages. The last has marks in colour burnt into it. */
async function faint(name = 'Faint'): Promise<MadeFile> {
  const doc = await PDFDocument.create();
  for (let p = 0; p < 3; p++) doc.addPage([595, 842]).drawImage(await doc.embedPng(poorPage(p, p === 2)), { x: 0, y: 0, width: 595, height: 842 });
  return { name: `${name}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) };
}

/** A clean, typeset page: black on white, with a block of mid grey where the poor pages have red. */
async function typeset(): Promise<MadeFile> {
  const doc = await PDFDocument.create();
  for (let p = 0; p < 2; p++) {
    const page = doc.addPage([595, 842]);
    page.drawRectangle({ x: 67, y: 842 - 93, width: 60, height: 40, color: rgb(0, 0, 0) });
    page.drawRectangle({ x: 267, y: 842 - 93, width: 60, height: 40, color: rgb(0.5, 0.5, 0.5) });
    for (let y = 150; y < 700; y += 70) {
      for (let l = 0; l < 5; l++) page.drawLine({ start: { x: 40, y: y + l * 7 }, end: { x: 555, y: y + l * 7 }, thickness: 0.7, color: rgb(0, 0, 0) });
      for (let n = 0; n < 20; n++) page.drawEllipse({ x: 60 + n * 25, y: y + ((n * 5 + p) % 8) * 3.5, xScale: 4.4, yScale: 3.2, color: rgb(0, 0, 0) });
    }
  }
  return { name: 'Typeset.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) };
}

/** Where a spot of a page (in points) is on the screen. `within` narrows it down, to bars brought forward or to the magnifying glass. */
const onScreen = (page: Page, n: number, [x, y]: Point, within = '.stage > .viewer') =>
  page.evaluate(
    ({ n, x, y, within }) => {
      const sheets = [...document.querySelectorAll<HTMLElement>(`${within} .sheet[data-page="${n}"]`)];
      const sheet = sheets.find((s) => within.includes('.carried') || !s.closest('.carried'));
      if (!sheet || sheet.dataset.state !== 'ready') return null;
      const r = sheet.getBoundingClientRect();
      return [r.left + (x / 595) * r.width, r.top + (y / 842) * r.height] as [number, number];
    },
    { n, x, y, within },
  );

/** The colour that is shown at a point of the screen, after every filter: what the reader sees. */
async function seenAt(page: Page, [x, y]: Point): Promise<Rgb> {
  const { data, channels, w, h } = pixelsOf(await page.screenshot({ clip: { x: Math.round(x) - 2, y: Math.round(y) - 2, width: 5, height: 5 } }));
  return [0, 1, 2].map((c) => Math.round(Array.from({ length: w * h }, (_, i) => data[i * channels + c]).reduce((a, b) => a + b, 0) / (w * h))) as Rgb;
}

/** The colour shown at a spot of a page. Null while the page is not drawn, or the spot is off the screen. */
async function seen(page: Page, n: number, spot: Point, within?: string): Promise<Rgb | null> {
  const at = await onScreen(page, n, spot, within);
  const { width, height } = page.viewportSize()!;
  return at && at[0] > 3 && at[1] > 3 && at[0] < width - 3 && at[1] < height - 3 ? seenAt(page, at) : null;
}

/** Zoom in with the pointer between the patch of print and the patch of paper, so that both stay on screen. */
async function zoomIn(page: Page, steps: number) {
  const [ink, paper] = [(await onScreen(page, 1, INK))!, (await onScreen(page, 1, PAPER))!];
  await page.mouse.move(ink[0] + (paper[0] - ink[0]) / 4, ink[1]);
  await page.keyboard.down('Control');
  for (let i = 0; i < steps; i++) await page.mouse.wheel(0, -120);
  await page.keyboard.up('Control');
}

const every = (colour: Rgb | null, test: (level: number) => boolean) => !!colour && colour.every(test);
const white = (colour: Rgb | null) => every(colour, (v) => v >= 250);
const black = (colour: Rgb | null) => every(colour, (v) => v <= 30);
/** As the photocopy is: grey paper, grey print. */
const greyPaper = (colour: Rgb | null) => every(colour, (v) => v >= 180 && v <= 200);
const greyPrint = (colour: Rgb | null) => every(colour, (v) => v >= 80 && v <= 100);

const expectClean = async (page: Page, n: number, within?: string) => {
  await expect.poll(async () => white(await seen(page, n, PAPER, within)), { message: `white paper on page ${n}` }).toBe(true);
  expect(black(await seen(page, n, INK, within)), `black print on page ${n}`).toBe(true);
};
const expectAsItIs = async (page: Page, n: number) => {
  await expect.poll(async () => greyPaper(await seen(page, n, PAPER)), { message: `grey paper on page ${n}` }).toBe(true);
  expect(greyPrint(await seen(page, n, INK)), `grey print on page ${n}`).toBe(true);
};

/** The filters on the page pictures on screen, in order. */
const filters = (page: Page, within = '.stage > .viewer') => page.locator(`${within} .sheet-canvas canvas`).evaluateAll((all) => all.map((c) => (c as HTMLElement).style.filter));

const cleanUpSwitch = (page: Page) => page.getByRole('menu', { name: 'View options and export' }).getByRole('menuitemcheckbox', { name: 'Clean up a faint copy' });

/** Open the menu at the switch, which on a phone is with the other settings. */
async function openAtSwitch(page: Page) {
  await openMenu(page);
  if (!(await cleanUpSwitch(page).isVisible())) await page.getByRole('menuitem', { name: 'More settings' }).click();
}

async function cleanUp(page: Page, on = true) {
  await openAtSwitch(page);
  await cleanUpSwitch(page).click();
  await expect(cleanUpSwitch(page)).toBeChecked({ checked: on });
  await closeMenu(page);
}

test.describe('a faint copy', () => {
  test.beforeEach(async ({ page }) => openScore(page, await faint()));

  test('is shown with white paper and black notes, and as it is when switched off again', async ({ page }) => {
    await expectAsItIs(page, 1);
    const before = [await seen(page, 1, PAPER), await seen(page, 1, INK)];
    expect(await filters(page)).toEqual(['']);

    // The page behind the menu changes at once, so the menu stays open to show it.
    await openAtSwitch(page);
    await cleanUpSwitch(page).click();
    await expect(cleanUpSwitch(page)).toBeChecked();
    await expect.poll(() => filters(page)).toEqual([expect.stringMatching(/^grayscale\(1\) brightness\([\d.]+\) contrast\([\d.]+\)$/)]);
    await closeMenu(page);
    await expectClean(page, 1);
    expect((await storedScore(page)).cleanUp).toBe(true);

    await cleanUp(page, false);
    await expectAsItIs(page, 1);
    expect([await seen(page, 1, PAPER), await seen(page, 1, INK)]).toEqual(before);
    expect(await filters(page)).toEqual(['']);
    expect((await storedScore(page)).cleanUp).toBe(false);
  });

  test('keeps the colours that are on a page', async ({ page }) => {
    await turn(page, 'End', '3');
    await cleanUp(page);
    await expectClean(page, 3);
    const [red, blue] = [(await seen(page, 3, RED))!, (await seen(page, 3, BLUE))!];
    expect(red[0]).toBeGreaterThan(230);
    expect(Math.max(red[1], red[2])).toBeLessThan(60);
    expect(blue[2]).toBeGreaterThan(230);
    expect(Math.max(blue[0], blue[1])).toBeLessThan(60);
    // The pages without colour are still made grey: each page is read for itself.
    const [here] = await filters(page);
    expect(here).not.toContain('grayscale');
    await turn(page, 'Home', '1');
    expect(await filters(page)).toEqual([expect.stringContaining('grayscale(1)')]);
  });

  test('is cleaned first and tinted after, so night paper is black with light notes', async ({ page }) => {
    await chooseSetting(page, 'Page colour', 'Night');
    // Uncleaned, night paper is a murky grey.
    await expect.poll(async () => every(await seen(page, 1, PAPER), (v) => v > 60 && v < 95)).toBe(true);
    await cleanUp(page);
    await expect.poll(async () => every(await seen(page, 1, PAPER), (v) => v <= 40), { message: 'black paper' }).toBe(true);
    expect(every(await seen(page, 1, INK), (v) => v >= 210), 'light print').toBe(true);
    await chooseSetting(page, 'Page colour', 'Sepia');
    const paper = (await seen(page, 1, PAPER))!;
    // Sepia paper: light, and warmer than white.
    expect(paper[0]).toBeGreaterThan(225);
    expect(paper[0]).toBeGreaterThan(paper[2]);
    expect(black(await seen(page, 1, INK))).toBe(true);
  });

  test('stays clean when zoomed in, where the page is drawn again sharper', async ({ page }) => {
    await cleanUp(page);
    await expectClean(page, 1);
    const [fitted] = await filters(page);
    const width = () => page.locator('.stage > .viewer .sheet-canvas canvas').evaluate((c) => (c as HTMLCanvasElement).width);
    const small = await width();
    await zoomIn(page, 6);
    await expect.poll(width).toBeGreaterThan(small * 1.5);
    // The same levels as before: the page does not change its look as it sharpens.
    expect(await filters(page)).toEqual([fitted]);
    await expectClean(page, 1);
    await page.getByRole('button', { name: 'Fit page' }).click();
    await expect.poll(width).toBe(small);
    expect(await filters(page)).toEqual([fitted]);
    await expectClean(page, 1);
  });

  test('is clean in the scrolling layout, zoomed in as well', async ({ page }) => {
    await cleanUp(page);
    await chooseSetting(page, 'Layout', 'Scroll');
    await expectClean(page, 1);
    const width = () => page.locator('.stage > .viewer .sheet[data-page="1"] canvas').evaluate((c) => (c as HTMLCanvasElement).width);
    const small = await width();
    await zoomIn(page, 3);
    await expect.poll(width).toBeGreaterThan(small * 1.3);
    await expectClean(page, 1);
    await page.getByRole('button', { name: 'Fit width' }).click();
    await expect.poll(width).toBe(small);
    // Further down the column, and every page in it.
    await page.mouse.move(400, 700);
    await page.mouse.wheel(0, 1100);
    await expectClean(page, 2);
    for (const filter of await filters(page)) expect(filter).toContain('brightness');
  });

  test('is clean from the first frame of a page turn, drawn ahead or not', async ({ page, cdp }) => {
    await toggleSetting(page, 'Hide the bars when you turn');
    await cleanUp(page);
    await expectClean(page, 1);
    // How each page picture looked at the moment it was put on screen, before anything could be painted.
    await page.evaluate(() => {
      const w = window as unknown as { arrived: { page?: string; filter: string }[] };
      w.arrived = [];
      new MutationObserver((changes) => {
        for (const change of changes) for (const node of change.addedNodes) if (node instanceof HTMLCanvasElement) w.arrived.push({ page: node.closest<HTMLElement>('.sheet')?.dataset.page, filter: node.style.filter });
      }).observe(document.querySelector('.stage')!, { childList: true, subtree: true });
    });
    const arrived = () => page.evaluate(() => (window as unknown as { arrived: { page?: string; filter: string }[] }).arrived);
    // Time for the next page to be drawn ahead, as it is in a rehearsal.
    await page.waitForTimeout(1200);

    const frames = await filmed(cdp, async () => {
      // Two pages on: only the next one was drawn ahead, so this one is drawn as it is turned to.
      await turn(page, 'End', '3');
      await expectClean(page, 3);
      // Drawn ahead, or kept from before.
      await turn(page, 'ArrowLeft', '2');
      await expectClean(page, 2);
      await turn(page, 'ArrowLeft', '1');
      await expectClean(page, 1);
    });

    const pictures = await arrived();
    expect(pictures.map((p) => p.page)).toEqual(['3', '2', '1']);
    for (const picture of pictures) expect(picture.filter).toContain('brightness(');
    // And in what was painted: no frame has the grey paper of the uncleaned copy in it.
    expect(frames.length).toBeGreaterThan(0);
    for (const frame of frames) expect(uncleanedShare(frame)).toBeLessThan(0.05);
  });

  test('another window follows', async ({ page, pageErrors }) => {
    const other = await page.context().newPage();
    other.on('pageerror', (e) => pageErrors.push(e.message));
    await other.goto('./');
    await ready(other);
    await expectAsItIs(other, 1);
    await cleanUp(page);
    await expectClean(other, 1);
    await cleanUp(page, false);
    await expectAsItIs(other, 1);
  });

  test('is clean under the magnifying glass and in the grid of pages', async ({ page }) => {
    await cleanUp(page);
    await menuItem(page, 'Magnifying glass');
    const glass = async () => {
      const box = (await page.locator('.loupe-glass').boundingBox())!;
      return [box.x + box.width / 2, box.y + box.height / 2] as Point;
    };
    for (const [spot, expected] of [[PAPER, white], [INK, black]] as const) {
      await drag(page, await glass(), (await onScreen(page, 1, spot))!);
      await expect.poll(async () => expected(await seenAt(page, await glass()))).toBe(true);
    }
    expect(await filters(page, '.loupe')).toEqual(await filters(page));
    // Switched off with the glass out, the glass follows. (Escape would put the glass away before it closes the menu.)
    for (const expected of [greyPrint, black]) {
      await openAtSwitch(page);
      await cleanUpSwitch(page).click();
      await page.locator('.scrim').click({ position: { x: 20, y: 900 } });
      await expect(page.locator('.menu')).toHaveCount(0);
      await expect.poll(async () => expected(await seenAt(page, await glass()))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(page.locator('.loupe')).toHaveCount(0);

    await page.locator('.page-count').click();
    const thumb = page.locator('.overview .thumb').first();
    await expect(thumb.locator('img')).toBeVisible();
    const small = (await thumb.locator('.thumb-page').boundingBox())!;
    const inThumb = ([x, y]: Point): Point => [small.x + (x / 595) * small.width, small.y + (y / 842) * small.height];
    // A small picture, kept as a JPEG: nearly white and nearly black.
    await expect.poll(async () => every(await seenAt(page, inThumb(PAPER)), (v) => v >= 240)).toBe(true);
    expect(every(await seenAt(page, inThumb(INK)), (v) => v <= 45)).toBe(true);
  });

  test('cleans bars brought forward by Turn early, and copies of bars pasted on a page', async ({ page }) => {
    // As they are stored: a box round the top of page 1 to show again on page 2, and on page 2 a pasted picture the grey of the paper, and a red line.
    const { id } = await storedScore(page);
    const copy = `data:image/png;base64,${png(8, 8, new Uint8Array(8 * 8 * 3).fill(190)).toString('base64')}`;
    await page.evaluate(
      async ({ id, copy }) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const q = indexedDB.open('leggio');
          q.onsuccess = () => resolve(q.result);
          q.onerror = () => reject(q.error as Error);
        });
        const tx = db.transaction('annotations', 'readwrite');
        tx.objectStore('annotations').put({ scoreId: id, page: 1, items: [{ id: 'bars', type: 'carry', x: 40, y: 0, w: 400, h: 110 }] });
        const line = { id: 'line', type: 'stroke', tool: 'pen', color: '#e00000', width: 10, straight: true, points: [440, 130, 500, 130] };
        tx.objectStore('annotations').put({ scoreId: id, page: 2, items: [{ id: 'copy', type: 'image', x: 440, y: 50, w: 60, h: 40, src: copy }, line] });
        await new Promise((done) => (tx.oncomplete = done));
        db.close();
      },
      { id, copy },
    );
    await page.reload();
    await ready(page);
    await turn(page, 'ArrowRight', '2');
    await expect(page.locator('.stage .carried .sheet[data-state="ready"]')).toHaveCount(1);
    const [pasted, line]: Point[] = [[470, 70], [470, 130]];
    await expect.poll(async () => greyPaper(await seen(page, 2, pasted))).toBe(true);
    expect(await seen(page, 2, line)).toEqual([224, 0, 0]);
    expect(greyPaper(await seen(page, 1, PAPER, '.stage .carried'))).toBe(true);

    await cleanUp(page);
    await expectClean(page, 2);
    await expectClean(page, 1, '.stage .carried');
    expect(white(await seen(page, 2, pasted)), 'the pasted copy is cleaned like its page').toBe(true);
    // A marking that is no picture of a page stays exactly as it was drawn.
    expect(await seen(page, 2, line)).toEqual([224, 0, 0]);
  });

  test('white-out is the white of the cleaned paper, and bars sent as a picture go out clean', async ({ page }) => {
    await cleanUp(page);
    await expectClean(page, 1);
    // A strip of white-out across the middle of the patch of print.
    await page.keyboard.press('w');
    await drag(page, (await onScreen(page, 1, [58, 73]))!, (await onScreen(page, 1, [138, 73]))!);
    // With the pen in hand white-out has no outline: it is paper.
    await page.keyboard.press('p');
    const above: Point = [97, 60];
    await expect.poll(async () => white(await seen(page, 1, INK))).toBe(true);
    expect(await seen(page, 1, INK)).toEqual(await seen(page, 1, PAPER));
    expect(black(await seen(page, 1, above))).toBe(true);

    // Boxed with Copy bars and sent: the picture is what is read here, not the grey original.
    const [x0, y0, x1, y1] = [50, 45, 250, 100];
    await page.keyboard.press('b');
    await drag(page, (await onScreen(page, 1, [x0, y0]))!, (await onScreen(page, 1, [x1, y1]))!);
    const download = page.waitForEvent('download');
    await page.locator('.toast').getByRole('button', { name: 'Send' }).click();
    const file = await (await download).createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of file) chunks.push(chunk as Buffer);
    const { data, channels, w } = pixelsOf(Buffer.concat(chunks));
    const k = w / (x1 - x0);
    const at = ([x, y]: Point): Rgb => {
      const i = (Math.round((y - y0) * k) * w + Math.round((x - x0) * k)) * channels;
      return [data[i], data[i + 1], data[i + 2]];
    };
    expect(white(at(PAPER)), 'paper').toBe(true);
    expect(white(at(INK)), 'whited out').toBe(true);
    expect(black(at(above)), 'print').toBe(true);
  });

  test('is printed clean', async ({ page }) => {
    await cleanUp(page);
    await page.evaluate(() => {
      const w = window as unknown as { printed: number };
      w.printed = 0;
      window.print = () => {
        w.printed++;
      };
    });
    await menuItem(page, 'Print');
    await page.getByRole('button', { name: 'All 3 pages' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed), { timeout: 30_000 }).toBe(1);
    // The pictures that go to the printer, read where the paper and the print are.
    const sheets = await page.locator('.print-sheets img').evaluateAll(
      (all, spots) =>
        all.map((img) => {
          const picture = img as HTMLImageElement;
          const canvas = document.createElement('canvas');
          canvas.width = picture.naturalWidth;
          canvas.height = picture.naturalHeight;
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(picture, 0, 0);
          return spots.map(([x, y]) => [...ctx.getImageData(Math.round((x / 595) * canvas.width), Math.round((y / 842) * canvas.height), 1, 1).data.slice(0, 3)]);
        }),
      [PAPER, INK],
    );
    expect(sheets).toHaveLength(3);
    for (const [paper, ink] of sheets) {
      expect(paper).toEqual([255, 255, 255]);
      expect(Math.max(...ink)).toBeLessThan(40);
    }
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  });
});

test('the switch is remembered, for that score only', async ({ page }) => {
  await page.goto('./');
  await addPdfs(page, [await faint(), await faint('Other')]);
  await ready(page);
  await page.locator('.gesture-hint button').click();
  await expect(page.locator('.tab')).toHaveText(['Faint', 'Other']);
  await expect(page.locator('.tab.is-active')).toHaveText('Faint');
  await expectAsItIs(page, 1);
  await cleanUp(page);
  await expectClean(page, 1);

  await page.reload();
  await ready(page);
  await expectClean(page, 1);
  await openAtSwitch(page);
  await expect(cleanUpSwitch(page)).toBeChecked();
  await closeMenu(page);

  await page.getByRole('tab', { name: 'Other' }).click();
  await expect(page.locator('.tab.is-active')).toHaveText('Other');
  await expectAsItIs(page, 1);
  await openAtSwitch(page);
  await expect(cleanUpSwitch(page)).not.toBeChecked();
  await closeMenu(page);
  expect(Object.fromEntries((await stored(page)).scores.map((s) => [s.name, !!s.cleanUp]))).toEqual({ Faint: true, Other: false });
  await page.getByRole('tab', { name: 'Faint' }).click();
  await expectClean(page, 1);
});

test('a clean page is left exactly as it is', async ({ page }) => {
  await openScore(page, await typeset());
  const GREY: Point = [297, 73];
  const read = async () => [await seen(page, 1, PAPER), await seen(page, 1, INK), await seen(page, 1, GREY)];
  await expect.poll(read).toEqual([[255, 255, 255], [0, 0, 0], [expect.closeTo(128, -1), expect.closeTo(128, -1), expect.closeTo(128, -1)]]);
  const shown = await read();
  const before = await page.screenshot({ clip: { x: 0, y: 60, width: 820, height: 1000 } });
  await cleanUp(page);
  expect(await filters(page)).toEqual(['']);
  expect(await read()).toEqual(shown);
  // Not a pixel of it is different.
  expect(pixelsOf(await page.screenshot({ clip: { x: 0, y: 60, width: 820, height: 1000 } })).data.equals(pixelsOf(before).data)).toBe(true);
});

test('a typeset score is left as it is, on every page turned to', async ({ page }) => {
  await openScore(page);
  await cleanUp(page);
  expect(await filters(page)).toEqual(['']);
  for (const n of ['2', '3']) {
    await turn(page, 'ArrowRight', n);
    await expect(page.locator(`.stage > .viewer .sheet[data-page="${n}"][data-state="ready"]`)).toHaveCount(1);
    expect(await filters(page)).toEqual(['']);
  }
  await chooseSetting(page, 'Layout', 'Scroll');
  await expect(page.locator('.stage > .viewer .sheet[data-state="ready"]').first()).toBeVisible();
  for (const filter of await filters(page)) expect(filter).toBe('');
});

test.describe('with two pages side by side', () => {
  test.use({ viewport: LANDSCAPE });

  test('both are clean', async ({ page }) => {
    await openScore(page, await faint());
    await onPage(page, '1,2');
    await expectAsItIs(page, 2);
    await cleanUp(page);
    await expectClean(page, 1);
    await expectClean(page, 2);
    expect(await filters(page)).toHaveLength(2);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });

  test('the switch is with the other settings, and works', async ({ page }) => {
    await openScore(page, await faint());
    await openMenu(page);
    await expect(cleanUpSwitch(page)).toBeHidden();
    await page.getByRole('menuitem', { name: 'More settings' }).click();
    await cleanUpSwitch(page).click();
    await expect(cleanUpSwitch(page)).toBeChecked();
    await closeMenu(page);
    await expectClean(page, 1);
  });
});

/** Every frame the browser paints while `doing` runs, as pictures. */
async function filmed(cdp: CDPSession, doing: () => Promise<void>): Promise<Buffer[]> {
  const frames: Buffer[] = [];
  cdp.on('Page.screencastFrame', (frame) => {
    frames.push(Buffer.from(frame.data, 'base64'));
    void cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  await doing();
  await cdp.send('Page.stopScreencast');
  return frames;
}

/** How much of the middle of a painted frame is the flat grey of the photocopy's paper. Cleaned, next to none of it is; uncleaned, nearly all. */
function uncleanedShare(frame: Buffer) {
  const { data, channels, w, h } = pixelsOf(frame);
  let [grey, all] = [0, 0];
  for (let y = Math.round(h * 0.2); y < h * 0.8; y += 3) {
    for (let x = Math.round(w * 0.15); x < w * 0.85; x += 3) {
      const at = (y * w + x) * channels;
      if ([0, 1, 2].every((c) => data[at + c] >= 175 && data[at + c] <= 205)) grey++;
      all++;
    }
  }
  return grey / all;
}
