import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { pictureSize } from '../../src/passage';
import { tempoShape } from '../../src/tempo';
import type { Item, Score } from '../../src/types';
import { chooseSetting, drag, expect, openScore, ready, stored, storedItems, take, test, toast, turn } from './helpers';

// Nothing here should so much as write an error to the console.
test.use({ strictConsole: true });

const COPIED = 'Copied. Paste the bars on another page, or send them as a picture.';
const RED = '#c8362b';
const BLUE = '#1f4fbf';
const GREEN = '#1f7a3a';
/** A box in page points: left, top, right, bottom. */
type Rect = [number, number, number, number];

const line = (id: string, points: number[], color = RED, more: Partial<Item> = {}) => ({ id, type: 'stroke', tool: 'pen', color, width: 3, points, ...more }) as Item;
const sendButton = (page: Page) => toast(page).getByRole('button', { name: 'Send' });

/** Put markings on a page, and change the score, behind the app's back. Then open the app again. */
async function prepare(page: Page, n: number, items: Item[], change: Partial<Score> = {}) {
  await openScore(page);
  const [score] = (await stored(page)).scores;
  await page.evaluate(
    async ([score, record]) => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const q = indexedDB.open('leggio');
        q.onsuccess = () => resolve(q.result);
      });
      await new Promise<void>((resolve) => {
        const tx = db.transaction(['scores', 'annotations'], 'readwrite');
        tx.objectStore('scores').put(score);
        tx.objectStore('annotations').put(record);
        tx.oncomplete = () => resolve();
      });
      db.close();
    },
    [{ ...score, ...change }, { scoreId: score.id, page: n, items }] as const,
  );
  await page.reload();
  await ready(page);
}

/** Screen pixels to a point of the page, and where a point of the page is on screen. */
async function sheet(page: Page) {
  const r = (await page.locator('.stage .ink-main').boundingBox())!;
  const onScreen = r.width / 595;
  return { onScreen, at: (x: number, y: number): [number, number] => [r.x + x * onScreen, r.y + y * onScreen] };
}

/** Drag a box round some bars with Copy bars. */
async function box(page: Page, [x0, y0, x1, y1]: Rect) {
  const { at } = await sheet(page);
  await take(page, 'b');
  await drag(page, at(x0, y0), at(x1, y1));
  await expect(toast(page)).toContainText(COPIED);
  await expect(sendButton(page)).toBeVisible();
}

type Shared = { name: string; type: string; title: string; url: string; active: boolean; times: number };
type Sharing = 'shares' | 'dismissed' | 'refuses once' | 'breaks';

/** A tablet with a share sheet. What it is handed is kept for the test to look at. */
async function shareSheet(page: Page, how: Sharing = 'shares') {
  await page.addInitScript((how) => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query) => (query === '(pointer: coarse)' ? ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList) : real(query));
    let times = 0;
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (data?: ShareData) => !!data?.files?.length });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      async value(data: ShareData) {
        // A real share sheet opens only for a tap that has just happened.
        const active = navigator.userActivation.isActive;
        times += 1;
        if (how === 'dismissed') throw new DOMException('Share canceled', 'AbortError');
        if (how === 'breaks') throw new DOMException('No app took it', 'DataError');
        if (how === 'refuses once' && times === 1) throw new DOMException('Must be handling a user gesture', 'NotAllowedError');
        const file = data.files![0];
        const url = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.readAsDataURL(file);
        });
        (window as unknown as { shared: Shared }).shared = { name: file.name, type: file.type, title: data.title ?? '', url, active, times };
      },
    });
    (window as unknown as { shareTimes: () => number }).shareTimes = () => times;
  }, how);
}
const shared = async (page: Page) => (await page.waitForFunction(() => (window as unknown as { shared?: Shared }).shared)).jsonValue() as Promise<Shared>;
const shareTimes = (page: Page) => page.evaluate(() => (window as unknown as { shareTimes: () => number }).shareTimes());

/** Tap Send and take what the share sheet was handed. */
async function send(page: Page) {
  await page.evaluate(() => delete (window as unknown as { shared?: Shared }).shared);
  await sendButton(page).click();
  return shared(page);
}

const COUNTS = { total: 0, white: 0, dark: 0, red: 0, blue: 0, green: 0, yellow: 0 };
type Counts = typeof COUNTS;

/** A picture's size, and the colours of its pixels in each of some areas (left, top, right, bottom, in pixels). */
function look<K extends string>(page: Page, url: string, areas: Record<K, Rect>) {
  return page.evaluate(
    async ([url, areas, none]) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);
      const count = ([x0, y0, x1, y1]: number[]) => {
        const c = { ...none };
        const left = Math.max(0, Math.floor(x0));
        const top = Math.max(0, Math.floor(y0));
        const w = Math.min(canvas.width, Math.ceil(x1)) - left;
        const h = Math.min(canvas.height, Math.ceil(y1)) - top;
        if (w <= 0 || h <= 0) return c;
        const { data } = ctx.getImageData(left, top, w, h);
        for (let i = 0; i < data.length; i += 4) {
          const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
          c.total += 1;
          if (r >= 250 && g >= 250 && b >= 250) c.white += 1;
          else if (r < 80 && g < 80 && b < 80) c.dark += 1;
          else if (r > 170 && g < 100 && b < 100) c.red += 1;
          else if (b > 150 && r < 80 && g < 120) c.blue += 1;
          else if (g > 100 && r < 80 && b < 100) c.green += 1;
          else if (r > 230 && g > 200 && b < 170) c.yellow += 1;
        }
        return c;
      };
      return { width: canvas.width, height: canvas.height, areas: Object.fromEntries(Object.entries(areas as Record<string, number[]>).map(([name, area]) => [name, count(area)])) };
    },
    [url, areas, COUNTS] as const,
  ) as Promise<{ width: number; height: number; areas: Record<K, Counts> }>;
}

/** Where things on the page are in the picture of a box: areas given in page points come back in pixels. */
async function layout(page: Page, [x0, y0, x1, y1]: Rect) {
  const { onScreen } = await sheet(page);
  const size = pictureSize(x1 - x0, y1 - y0, onScreen);
  const px = ([a, b, c, d]: Rect): Rect => [(a - x0) * size.scale, (b - y0) * size.scale, (c - x0) * size.scale, (d - y0) * size.scale];
  return { ...size, onScreen, px, strip: [0, size.height + 2, size.width, size.height + size.strip] as Rect };
}

/** The size written at the start of a PNG file. */
function pngSize(bytes: Buffer) {
  expect(bytes.subarray(0, 8).toString('latin1')).toBe('\x89PNG\r\n\x1a\n');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

test('Copy bars says what the copy is good for, and offers to send it for long enough to reach the button', async ({ page }) => {
  await openScore(page);
  await take(page, 'b');
  await expect(page.locator('.annotate-hint')).toHaveText('Drag a box around bars to copy them, markings included. Then paste them on another page, or send them as a picture.');
  await box(page, [40, 140, 480, 270]);
  await expect(toast(page)).toHaveText(`${COPIED}Send`);
  // Longer than other messages with a button: there are two things to read here.
  await page.waitForTimeout(8000);
  await expect(sendButton(page)).toBeVisible();
  await expect(sendButton(page)).toHaveCount(0, { timeout: 4000 });
});

test.describe('on a tablet', () => {
  test('Send hands the share sheet a picture of the bars on white paper, with the markings on them and cut off at the box', async ({ page }) => {
    await shareSheet(page);
    const bars: Rect = [30, 2, 480, 270];
    await prepare(
      page,
      2,
      [
        { id: 'hl', type: 'stroke', tool: 'highlighter', color: '#ffd60a', width: 14, points: [60, 215, 180, 215, 300, 215] },
        // One line runs out of the box to the right, the other out of the bottom of it.
        line('across', [100, 190, 330, 190, 560, 190]),
        line('down', [400, 230, 400, 265, 400, 300]),
        { id: 'bow', type: 'stamp', kind: 'downbow', x: 150, y: 170, size: 20, color: BLUE },
        { id: 'words', type: 'text', x: 220, y: 252, text: 'sul tasto', size: 14, color: GREEN },
        // Helps for the player, in the empty top of the page: none of them is for whoever gets the picture.
        { id: 'note', type: 'note', x: 100, y: 15, size: 20, text: 'Ask about this' },
        { id: 'cut', type: 'cut', x: 150, y: 5, w: 50, h: 20 },
        { id: 'carry', type: 'carry', x: 250, y: 5, w: 50, h: 20 },
      ],
      { name: 'Brahms: Symphony 2 / Violin I', flags: [{ id: 'f', page: 2, x: 350, y: 24, at: 1 }], places: [{ id: 'a', label: 'A', page: 2, x: 420, y: 15 }] },
    );
    await chooseSetting(page, 'Page colour', 'Night');
    await turn(page, 'ArrowRight', '2');
    await box(page, bars);
    const file = await send(page);

    expect(file).toMatchObject({ name: 'Brahms Symphony 2 Violin I, page 2.png', type: 'image/png', title: 'Brahms: Symphony 2 / Violin I, page 2, at letter A', active: true, times: 1 });
    // Nothing is said: the share sheet has said it.
    await expect(toast(page)).toBeEmpty();
    const { width, height, strip, px } = await layout(page, bars);
    const picture = await look(page, file.url, {
      print: px([40, 60, 470, 140]),
      margin: px([30, 40, 36, 268]),
      top: px([30, 2, 480, 28]),
      highlight: px([80, 211, 280, 219]),
      rightEdge: px([479, 185, 480, 195]),
      bottomEdge: px([395, 269, 405, 270]),
      bow: px([138, 158, 162, 182]),
      words: px([220, 238, 290, 256]),
      strip,
      stripEnd: [width - 40, height + 10, width - 10, height + 30],
    });
    expect(Math.abs(picture.width - width)).toBeLessThanOrEqual(2);
    expect(Math.abs(picture.height - (height + (strip[3] - height)))).toBeLessThanOrEqual(2);
    const a = picture.areas;
    // The printed music, black on white whatever the page colour on screen.
    expect(a.print.dark).toBeGreaterThan(2000);
    expect(a.print.white).toBeGreaterThan(a.print.total / 2);
    expect(a.margin.white).toBe(a.margin.total);
    // The highlighter lets the staff show through.
    expect(a.highlight.yellow).toBeGreaterThan(a.highlight.total / 2);
    expect(a.highlight.dark).toBeGreaterThan(100);
    // Both lines reach the edge of the picture, and end there.
    expect(a.rightEdge.red).toBeGreaterThan(0);
    expect(a.bottomEdge.red).toBeGreaterThan(0);
    expect(a.strip.red).toBe(0);
    expect(a.bow.blue).toBeGreaterThan(20);
    expect(a.words.green).toBeGreaterThan(20);
    // No note icon, greyed-out bars, Turn early frame, flag or place tag.
    expect(a.top.white).toBe(a.top.total);
    // The caption is dark writing on a plain strip that is not paper.
    expect(a.strip.white).toBe(0);
    expect(a.strip.dark).toBeGreaterThan(50);
    expect(a.stripEnd).toMatchObject({ white: 0, dark: 0 });
  });

  test('what is whited out is blank in the picture, under the highlighting and the writing on it', async ({ page }) => {
    await shareSheet(page);
    const bars: Rect = [30, 2, 480, 270];
    await prepare(page, 2, [
      // Made last, and still under the rest.
      { id: 'hl', type: 'stroke', tool: 'highlighter', color: '#ffd60a', width: 10, points: [200, 100, 240, 100, 280, 100] },
      line('over', [80, 95, 115, 95, 150, 95]),
      { id: 'cover', type: 'stroke', tool: 'whiteout', color: '#ffffff', width: 26, points: [60, 100, 180, 100, 300, 100] } as Item,
    ]);
    await turn(page, 'ArrowRight', '2');
    await box(page, bars);
    const file = await send(page);
    const { px } = await layout(page, bars);
    const picture = await look(page, file.url, {
      blank: px([160, 92, 190, 108]),
      written: px([85, 94, 145, 96]),
      marked: px([205, 98, 275, 102]),
      print: px([320, 60, 470, 140]),
    });
    expect(picture.areas.blank.white).toBe(picture.areas.blank.total);
    expect(picture.areas.written.red).toBeGreaterThan(0);
    expect(picture.areas.marked.yellow).toBeGreaterThan(0);
    expect(picture.areas.marked.dark).toBe(0);
    // Beside it the print is as it was.
    expect(picture.areas.print.dark).toBeGreaterThan(0);
  });

  test('a line on a hidden layer is left out, and is there once the layer shows again', async ({ page }) => {
    await shareSheet(page);
    const bars: Rect = [40, 140, 480, 270];
    const hidden = [
      { id: 'mine', name: 'My markings', visible: true },
      { id: 'teacher', name: 'Teacher', visible: false },
    ];
    await prepare(page, 1, [line('theirs', [80, 230, 240, 230, 400, 230], BLUE, { layer: 'teacher' }), line('mine', [80, 200, 240, 200, 400, 200])], { layers: hidden });
    const { px } = await layout(page, bars);
    const areas = { all: px(bars) };
    await box(page, bars);
    const without = (await look(page, (await send(page)).url, areas)).areas.all;
    expect(without.red).toBeGreaterThan(500);
    expect(without.blue).toBe(0);

    await page.getByRole('button', { name: 'Done annotating' }).click();
    await page.getByRole('button', { name: 'View options and export' }).click();
    await page.locator('.menu-item', { hasText: 'Layers' }).click();
    await page.getByRole('switch', { name: 'Show Teacher' }).click();
    await page.getByRole('button', { name: 'Close layers' }).click();
    await box(page, bars);
    const shown = (await look(page, (await send(page)).url, areas)).areas.all;
    expect(shown.red).toBeGreaterThan(500);
    expect(shown.blue).toBeGreaterThan(500);
  });

  test('bars pasted earlier are in the picture, over the markings made before them and under those made after', async ({ page }) => {
    await shareSheet(page);
    const src = await (async () => {
      await page.goto('./');
      return page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 8;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#00a000';
        ctx.fillRect(0, 0, 8, 8);
        return canvas.toDataURL('image/png');
      });
    })();
    const bars: Rect = [40, 140, 480, 270];
    await prepare(page, 1, [line('under', [100, 200, 200, 200, 300, 200], BLUE), { id: 'pasted', type: 'image', x: 150, y: 160, w: 100, h: 80, src }, line('over', [100, 220, 200, 220, 300, 220])]);
    await box(page, bars);
    const { px } = await layout(page, bars);
    const { areas } = await look(page, (await send(page)).url, { pasted: px([152, 162, 248, 238]), before: px([100, 195, 148, 205]) });
    expect(areas.pasted.green).toBeGreaterThan(areas.pasted.total * 0.8);
    expect(areas.pasted.red).toBeGreaterThan(100);
    expect(areas.pasted.blue).toBe(0);
    expect(areas.before.blue).toBeGreaterThan(100);
  });

  test('a line of music is 1600 pixels across, and a single bar is not blown up without end', async ({ page }) => {
    await shareSheet(page);
    await openScore(page);
    const { onScreen } = await sheet(page);
    await box(page, [20, 150, 575, 240]);
    const line = await look(page, (await send(page)).url, {});
    expect(Math.abs(line.width - 1600)).toBeLessThanOrEqual(3);
    expect(line.width).toBeGreaterThanOrEqual(2 * 555 * onScreen);
    // Eight pixels to a point is as fine as it gets.
    await box(page, [100, 160, 160, 200]);
    const bar = await look(page, (await send(page)).url, {});
    expect(Math.abs(bar.width - 480)).toBeLessThanOrEqual(3);
    expect(bar.height).toBeGreaterThanOrEqual(320);
  });

  test.describe('on a very large screen', () => {
    test.use({ viewport: { width: 1700, height: 2400 } });
    test('the picture is twice as sharp as the screen, until that would make more than 8 megapixels', async ({ page }) => {
      await shareSheet(page);
      await openScore(page);
      const { onScreen } = await sheet(page);
      await box(page, [20, 150, 575, 240]);
      const line = await look(page, (await send(page)).url, {});
      expect(line.width).toBeGreaterThan(2400);
      expect(Math.abs(line.width - 2 * 555 * onScreen)).toBeLessThanOrEqual(3);

      // A whole page at twice its size on screen would be far too large.
      expect(595 * 842 * (2 * onScreen) ** 2).toBeGreaterThan(12_000_000);
      const page1: Rect = [1, 1, 594, 841];
      await box(page, page1);
      const whole = await look(page, (await send(page)).url, {});
      expect(whole.width * whole.height).toBeLessThanOrEqual(8_000_000);
      expect(whole.width * whole.height).toBeGreaterThan(7_600_000);
      // Still the shape of the page, with the caption under it.
      const { width, strip } = await layout(page, page1);
      expect(Math.abs(whole.width - width)).toBeLessThanOrEqual(2);
      expect(Math.abs(whole.height - strip[3])).toBeLessThanOrEqual(2);
    });
  });

  test('closing the share sheet without sending says nothing and saves nothing', async ({ page }) => {
    await shareSheet(page, 'dismissed');
    await openScore(page);
    let downloads = 0;
    page.on('download', () => (downloads += 1));
    await box(page, [40, 140, 480, 270]);
    await sendButton(page).click();
    await expect.poll(() => shareTimes(page)).toBe(1);
    await page.waitForTimeout(600);
    await expect(toast(page)).toBeEmpty();
    expect(downloads).toBe(0);
  });

  test('a picture that is not ready when Send is tapped is sent as soon as it is', async ({ page }) => {
    await shareSheet(page);
    // Saving the picture takes a second and a half here.
    await page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (done, ...rest) {
        real.call(this, (blob) => setTimeout(() => done(blob), 1500), ...rest);
      };
    });
    await openScore(page);
    await box(page, [40, 140, 480, 270]);
    await sendButton(page).click();
    await expect(toast(page)).toHaveText('Making the picture…');
    expect(await shareTimes(page)).toBe(0);
    expect(await shared(page)).toMatchObject({ name: 'score, page 1.png', times: 1 });
    await expect(toast(page)).toBeEmpty();
  });

  test('a share sheet that will not open for a late picture is offered again, and one that breaks leaves the picture in the downloads', async ({ page }) => {
    await shareSheet(page, 'refuses once');
    await openScore(page);
    await box(page, [40, 140, 480, 270]);
    await sendButton(page).click();
    await expect(toast(page)).toHaveText('The picture is ready.Send');
    expect(await send(page)).toMatchObject({ name: 'score, page 1.png', active: true, times: 2 });
    await expect(toast(page)).toBeEmpty();

    await shareSheet(page, 'breaks');
    await page.reload();
    await ready(page);
    await box(page, [40, 140, 480, 270]);
    const download = page.waitForEvent('download');
    await sendButton(page).click();
    expect((await download).suggestedFilename()).toBe('score, page 1.png');
    await expect(toast(page)).toContainText('Picture saved to your downloads');
  });

  test('a tempo mark is in the picture as a note and a number, without the ring it has on screen', async ({ page }) => {
    await shareSheet(page);
    const bars: Rect = [30, 2, 480, 270];
    // In the empty top of the page.
    const mark = { id: 'tempo', type: 'tempo', x: 120, y: 18, bpm: 132, color: RED } as const;
    await prepare(page, 2, [mark]);
    await turn(page, 'ArrowRight', '2');
    await box(page, bars);
    const file = await send(page);
    const { px } = await layout(page, bars);
    const shape = tempoShape(mark);
    const xs = shape.head.filter((_, i) => i % 2 === 0);
    const { areas } = await look(page, file.url, {
      note: px([Math.min(...xs), shape.box.y0, shape.textX - 1, shape.box.y1]),
      number: px([shape.textX, shape.box.y0 + 2, shape.textX + shape.textWidth, shape.box.y1 - 2]),
      // Where the ring runs on screen: its left end, and above and below the writing.
      left: px([shape.box.x0 - 2, shape.box.y0 - 2, Math.min(...xs) - 2, shape.box.y1 + 2]),
      over: px([shape.box.x0 - 2, shape.box.y0 - 2, shape.box.x1 + 2, shape.box.y0 + 1]),
      under: px([shape.box.x0 - 2, shape.box.y1 - 1, shape.box.x1 + 2, shape.box.y1 + 2]),
    });
    expect(areas.note.red).toBeGreaterThan(100);
    expect(areas.number.red).toBeGreaterThan(200);
    for (const edge of [areas.left, areas.over, areas.under]) expect(edge.white).toBe(edge.total);
  });
});

test.describe('on a computer', () => {
  test('Send saves the picture to the downloads and copies it, ready to paste into a chat or a mail', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openScore(page);
    await box(page, [40, 140, 480, 270]);
    const download = page.waitForEvent('download');
    await sendButton(page).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('score, page 1.png');
    await expect(toast(page)).toHaveText('Picture saved to your downloads, and copied.');
    const saved = pngSize(await readFile(await file.path()));
    const { width, height, strip } = await layout(page, [40, 140, 480, 270]);
    expect(Math.abs(saved.width - width)).toBeLessThanOrEqual(2);
    expect(Math.abs(saved.height - strip[3])).toBeLessThanOrEqual(2);
    expect(height).toBeLessThan(saved.height);
    // The same picture is on the clipboard.
    const copied = await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      const bitmap = await createImageBitmap(await item.getType('image/png'));
      return { types: [...item.types], width: bitmap.width, height: bitmap.height };
    });
    expect(copied).toEqual({ types: ['image/png'], ...saved });
  });

  test('where the clipboard is closed to it, the picture is saved and only that is said', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.clipboard.write = () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
    });
    await openScore(page);
    await box(page, [40, 140, 480, 270]);
    const download = page.waitForEvent('download');
    await sendButton(page).click();
    expect((await download).suggestedFilename()).toBe('score, page 1.png');
    await expect(toast(page)).toHaveText('Picture saved to your downloads.');
  });

  test('a picture that cannot be made is said to have failed, and the bars are copied all the same', async ({ page }) => {
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.toBlob = (done) => done(null);
    });
    await openScore(page);
    await box(page, [40, 140, 480, 270]);
    await sendButton(page).click();
    await expect(toast(page)).toHaveText('A picture of these bars could not be made.');
    await turn(page, 'ArrowRight', '2');
    await page.keyboard.press('Control+v');
    await expect.poll(async () => (await storedItems(page, 2)).map((i) => i.type)).toEqual(['image']);
  });
});

for (const sent of [true, false]) {
  test(`Paste puts the bars and their markings on another page as before, ${sent ? 'after sending them' : 'without sending them'}`, async ({ page }) => {
    const bars: Rect = [40, 140, 480, 270];
    // One line lies inside the box, the other runs out of it: only the first is copied with the bars.
    await prepare(page, 1, [line('inside', [100, 200, 200, 200, 300, 200]), line('across', [100, 190, 330, 190, 560, 190], BLUE)]);
    await box(page, bars);
    if (sent) {
      const download = page.waitForEvent('download');
      await sendButton(page).click();
      await download;
    }
    await turn(page, 'ArrowRight', '2');
    await page.getByRole('button', { name: 'More tools and palette options' }).click();
    await page.getByRole('menuitem', { name: 'Paste' }).click();
    await expect.poll(async () => (await storedItems(page, 2)).length).toBe(2);
    const [picture, stroke] = (await storedItems(page, 2)) as [Extract<Item, { type: 'image' }>, Extract<Item, { type: 'stroke' }>];
    expect(picture).toMatchObject({ type: 'image', src: expect.stringMatching(/^data:image\/png;base64,/) });
    expect([picture.x, picture.y, picture.x + picture.w, picture.y + picture.h].map(Math.round)).toEqual(bars);
    expect(stroke).toMatchObject({ type: 'stroke', color: RED, points: [100, 200, 200, 200, 300, 200] });
    // The copy is the size it always was, not the size of the picture that was sent.
    const copy = pngSize(Buffer.from(picture.src.split(',')[1], 'base64'));
    expect(copy).toEqual({ width: Math.ceil(picture.w * 4), height: Math.ceil(picture.h * 4) });
    // And the page it came from is as it was.
    expect((await storedItems(page, 1)).map((i) => i.id)).toEqual(['inside', 'across']);
  });
}
