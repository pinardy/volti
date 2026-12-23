import type { CDPSession, Page } from '@playwright/test';
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream, type PDFPage } from 'pdf-lib';
import {
  chooseSetting,
  circle,
  drag,
  expect,
  exportPdf,
  highlights,
  inHand,
  line,
  menuItem,
  openScore,
  pen,
  penStroke,
  PHONE,
  ready,
  RULED,
  stopAnnotating,
  storedItems,
  strokes,
  take,
  test,
  toast,
  touch,
  turn,
  type Point,
} from './helpers';
import type { Item, StrokeItem } from '../../src/types';

type Clip = { x: number; y: number; width: number; height: number };
type Colours = Record<string, number>;

/** Part of the third line of music, with staff lines and notes in it, well inside a strip painted along y = 300. */
const PRINTED: Clip = { x: 420, y: 296, width: 160, height: 8 };
/** The strip that covers it. With the middle size it is some 15 pixels wide. */
const STRIP: [Point, Point] = [[400, 300], [600, 300]];
/** Clean paper in the left margin, and a strip painted down the middle of it. */
const MARGIN: Clip = { x: 6, y: 400, width: 40, height: 180 };
const DOWN_MARGIN: [Point, Point] = [[26, 430], [26, 550]];
const INK = '31,32,35';

/** White-out on the pages on screen. Its outline, shown with some tools, is not counted. */
const cover = (page: Page) => page.locator('.stage .ink-cover > path');
const outlines = (page: Page) => page.locator('.stage .ink-cover .cover-edge > *');
const selection = (page: Page) => page.locator('.sel-box');

/** The colours in a part of the screen as it looks, each with how many pixels have it. */
async function colours(page: Page, clip: Clip): Promise<Colours> {
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async (png) => {
    const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: 'image/png' }));
    const ctx = new OffscreenCanvas(picture.width, picture.height).getContext('2d')!;
    ctx.drawImage(picture, 0, 0);
    const { data } = ctx.getImageData(0, 0, picture.width, picture.height);
    const found: Record<string, number> = {};
    for (let i = 0; i < data.length; i += 4) {
      const colour = `${data[i]},${data[i + 1]},${data[i + 2]}`;
      found[colour] = (found[colour] ?? 0) + 1;
    }
    return found;
  }, png);
}

/** The one colour of clean paper, as the page shows it now. */
async function paperColour(page: Page) {
  const found = Object.keys(await colours(page, MARGIN));
  expect(found, 'the margin is clean paper').toHaveLength(1);
  return found[0];
}

/** Nothing but paper there. */
const blank = async (page: Page, clip: Clip, paper: string) => expect.poll(() => colours(page, clip)).toEqual({ [paper]: clip.width * clip.height });

/** Take the white-out and paint a strip. */
async function paint(page: Page, [from, to]: [Point, Point] = STRIP) {
  await take(page, 'w');
  const before = await cover(page).count();
  await drag(page, from, to);
  await expect(cover(page)).toHaveCount(before + 1);
}

/** The mouse, out of the way of what is looked at: under it the tool shows what it would do. */
const aside = (page: Page) => page.mouse.move(700, 900);

const whiteout = async (page: Page, n = 1) => (await storedItems(page, n)).filter((i): i is Item & StrokeItem => i.type === 'stroke' && i.tool === 'whiteout');

test.describe('on a tablet', () => {
  test.beforeEach(({ page }) => openScore(page));

  test('has a key, a tile among the tools that mark the page, sizes, and no colour', async ({ page }) => {
    await page.keyboard.press('w');
    await expect(inHand(page, 'White-out')).toHaveCount(1);
    await expect(inHand(page, 'White-out')).toHaveAttribute('aria-keyshortcuts', 'W');
    await expect(page.locator('.annotate-hint')).toHaveText('Paint over what is printed, then write on top. The PDF is not changed, and the eraser brings it back.');
    for (const swatch of await page.locator('.palette-colours .swatch').all()) await expect(swatch).toBeDisabled();

    await page.getByRole('button', { name: 'More tools and palette options' }).click();
    const tile = page.locator('.palette-menu').getByRole('group', { name: 'Mark the page' }).locator('.tool-tile', { hasText: 'White-out' });
    await expect(tile).toHaveAttribute('aria-pressed', 'true');
    await expect(tile).toHaveAttribute('aria-keyshortcuts', 'W');
    await page.keyboard.press('Escape');
    await expect(page.locator('.palette-menu')).toHaveCount(0);

    // Tapping the tool in hand opens its sizes, the middle one chosen, and there are no colours to choose from.
    await inHand(page, 'White-out').click();
    const sizes = page.getByRole('radiogroup', { name: 'White-out size' }).getByRole('radio');
    await expect(sizes).toHaveCount(5);
    await expect(sizes.nth(2)).toBeChecked();
    await expect(page.locator('.size-picker-colours')).toHaveCount(0);
    await expect(page.getByRole('slider', { name: /opacity/ })).toHaveCount(0);
    await sizes.nth(4).click();
    await drag(page, ...STRIP);
    await expect(cover(page)).toHaveAttribute('stroke-width', '26');
    expect((await whiteout(page))[0]).toMatchObject({ tool: 'whiteout', color: '#ffffff', width: 26, layer: 'mine' });
    expect((await whiteout(page))[0].opacity).toBeUndefined();
  });

  test('its tile takes it up, and a tooltip names it and its key', async ({ page }) => {
    await take(page, 'p');
    await page.getByRole('button', { name: 'More tools and palette options' }).click();
    await page.locator('.tool-tile', { hasText: 'White-out' }).click();
    await expect(inHand(page, 'White-out')).toHaveCount(1);
    await expect(page.locator('.palette-menu')).toHaveCount(0);
    await inHand(page, 'White-out').hover();
    await expect(page.locator('.tooltip')).toHaveText('White-out (W)');
  });

  for (const mode of ['White', 'Sepia', 'Night']) {
    test(`hides what is printed and cannot be told from the paper: ${mode.toLowerCase()}`, async ({ page }) => {
      if (mode !== 'White') await chooseSetting(page, 'Page colour', mode);
      const paper = await paperColour(page);
      const printed = await colours(page, PRINTED);
      expect(Object.keys(printed).length, 'music is printed there').toBeGreaterThan(1);
      expect(printed[paper] ?? 0).toBeLessThan(PRINTED.width * PRINTED.height * 0.9);

      await paint(page);
      await paint(page, DOWN_MARGIN);
      await aside(page);
      // With the tool in hand it is outlined, or there would be no telling where it is on clean paper.
      await expect(outlines(page)).toHaveCount(2);
      expect(Object.keys(await colours(page, MARGIN)).length).toBeGreaterThan(1);
      await blank(page, PRINTED, paper);

      // With the pen in hand, and when reading, there is nothing to see of it: no edge, no tint.
      await take(page, 'p');
      await aside(page);
      await expect(outlines(page)).toHaveCount(0);
      await blank(page, MARGIN, paper);
      await blank(page, PRINTED, paper);
      await stopAnnotating(page);
      await blank(page, MARGIN, paper);
      await blank(page, PRINTED, paper);
      // The printed page itself is as it was: only a marking lies on it.
      expect(await whiteout(page)).toHaveLength(2);
    });
  }

  test('lies under writing made before it and after it, and under highlighting', async ({ page }) => {
    const paper = await paperColour(page);
    await take(page, 'p');
    await drag(page, [440, 270], [440, 330]);
    await take(page, 'h');
    await drag(page, [490, 270], [490, 330]);
    await paint(page);
    await take(page, 'p');
    await drag(page, [540, 270], [540, 330]);
    await expect(strokes(page)).toHaveCount(2);
    await expect(highlights(page)).toHaveCount(1);
    await stopAnnotating(page);

    // Kept in the order they were made; it is the drawing that puts the white-out underneath.
    await expect.poll(async () => (await storedItems(page, 1)).map((i) => (i.type === 'stroke' ? i.tool : i.type))).toEqual(['pen', 'highlighter', 'whiteout', 'pen']);
    const layers = await page.locator('.stage .sheet svg.ink').evaluateAll((all) => all.map((svg) => svg.classList.item(1)));
    expect(layers).toEqual(['ink-cover', 'ink-highlight', 'ink-main']);

    const across = (x: number): Clip => ({ x: x - 6, y: 298, width: 12, height: 4 });
    expect((await colours(page, across(440)))[INK], 'the line drawn before').toBeGreaterThan(4);
    expect((await colours(page, across(540)))[INK], 'the line drawn after').toBeGreaterThan(4);
    const highlighted = await colours(page, across(490));
    expect(highlighted[paper] ?? 0, 'the highlighting drawn before').toBeLessThan(48);
    expect(highlighted[INK]).toBeUndefined();
    // Between them the print stays covered.
    await blank(page, { x: 455, y: 296, width: 20, height: 8 }, paper);
  });

  test('undo takes it back and redo paints it again', async ({ page }) => {
    const printed = await colours(page, PRINTED);
    await paint(page);
    await page.keyboard.press('Control+z');
    await expect(cover(page)).toHaveCount(0);
    await aside(page);
    await expect.poll(() => colours(page, PRINTED)).toEqual(printed);
    await page.keyboard.press('Control+Shift+z');
    await expect(cover(page)).toHaveCount(1);
    await expect.poll(() => whiteout(page)).toHaveLength(1);
  });

  test('the eraser brings back what was printed, whole or in part', async ({ page }) => {
    const printed = await colours(page, PRINTED);
    await paint(page);
    await take(page, 'e');
    await expect(outlines(page)).toHaveCount(1);
    await drag(page, [500, 260], [500, 340]);
    await expect(cover(page)).toHaveCount(0);
    await stopAnnotating(page);
    await expect.poll(() => colours(page, PRINTED)).toEqual(printed);
    expect(await whiteout(page)).toHaveLength(0);

    await paint(page);
    await take(page, 'e');
    await page.getByRole('radio', { name: 'Part of a line' }).click();
    await drag(page, [500, 260], [500, 340]);
    await expect(cover(page)).toHaveCount(2);
    const pieces = await whiteout(page);
    expect(pieces.map((p) => p.width)).toEqual([11, 11]);
    // Printed music shows again in the gap, and stays covered at either end.
    await stopAnnotating(page);
    expect(Object.keys(await colours(page, { x: 492, y: 296, width: 16, height: 8 })).length).toBeGreaterThan(1);
    await blank(page, { x: 420, y: 296, width: 50, height: 8 }, '255,255,255');
  });

  test('rubbing out what is written on it leaves the white-out; a second rub removes that too', async ({ page }) => {
    await paint(page);
    await take(page, 'p');
    await drag(page, [470, 300], [530, 300]);
    await expect(strokes(page)).toHaveCount(1);
    await take(page, 'e');
    // One rub, begun on bare white-out and carried on over the writing.
    await page.mouse.move(580, 300);
    await page.mouse.down();
    await expect(cover(page)).toHaveCount(0);
    await page.mouse.move(500, 300, { steps: 8 });
    await expect(strokes(page)).toHaveCount(0);
    await expect(cover(page)).toHaveCount(1);
    await page.mouse.move(420, 300, { steps: 8 });
    await page.mouse.up();
    await expect(cover(page)).toHaveCount(1);
    await expect.poll(async () => (await storedItems(page, 1)).map((i) => i.type === 'stroke' && i.tool)).toEqual(['whiteout']);
    // That was one step.
    await page.keyboard.press('Control+z');
    await expect(strokes(page)).toHaveCount(1);
    await expect(cover(page)).toHaveCount(1);
    await page.keyboard.press('Control+Shift+z');
    await expect(strokes(page)).toHaveCount(0);

    await drag(page, [580, 300], [420, 300]);
    await expect(cover(page)).toHaveCount(0);
    await expect.poll(() => storedItems(page, 1)).toEqual([]);
  });

  test('Select finds what is written on it first, and moves and deletes it; colours do nothing to it', async ({ page }) => {
    await take(page, 'p');
    await drag(page, [500, 270], [500, 330]);
    await paint(page);
    await take(page, 'v');
    await expect(outlines(page)).toHaveCount(1);
    // Where the two cross, the line is on top, though the white-out was made later.
    await page.mouse.click(500, 300);
    await expect(selection(page)).toHaveCount(1);
    await page.keyboard.press('Delete');
    await expect(strokes(page)).toHaveCount(0);
    await expect(cover(page)).toHaveCount(1);

    await page.mouse.click(560, 300);
    await expect(selection(page)).toHaveCount(1);
    const red = page.locator('.palette-colours .swatch').nth(1);
    await expect(red).toBeEnabled();
    await red.click();
    await expect(cover(page)).toHaveAttribute('stroke', '#ffffff');
    const [before] = await whiteout(page);
    expect(before.color).toBe('#ffffff');

    await drag(page, [560, 300], [560, 400]);
    await expect.poll(async () => (await whiteout(page))[0]?.points[1]).toBeGreaterThan(before.points[1] + 50);
    const [moved] = await whiteout(page);
    expect(moved.points[0]).toBeCloseTo(before.points[0], 0);
    expect(moved).toMatchObject({ id: before.id, tool: 'whiteout', color: '#ffffff', width: 11 });
    // What it covered is printed again, and what it covers now is not.
    await stopAnnotating(page);
    expect(Object.keys(await colours(page, PRINTED)).length).toBeGreaterThan(1);
    await blank(page, { ...PRINTED, y: 396 }, '255,255,255');

    await take(page, 'v');
    await page.mouse.click(560, 400);
    await expect(selection(page)).toHaveCount(1);
    await page.keyboard.press('Delete');
    await expect(cover(page)).toHaveCount(0);
    await expect.poll(() => storedItems(page, 1)).toEqual([]);
  });

  test('belongs to the layer in hand, hides with it, and goes along when markings are shared', async ({ page }) => {
    const printed = await colours(page, PRINTED);
    await paint(page);
    await stopAnnotating(page);
    const layers = async () => {
      await page.getByRole('button', { name: 'View options and export' }).click();
      await page.locator('.menu-item', { hasText: 'Layers' }).click();
    };
    const shown = page.getByRole('switch', { name: 'Show My markings' });
    await layers();
    await shown.click();
    await expect(cover(page)).toHaveCount(0);
    // The panel lies over that part of the page.
    await page.keyboard.press('Escape');
    await expect(shown).toHaveCount(0);
    await expect.poll(() => colours(page, PRINTED)).toEqual(printed);
    await layers();
    await shown.click();
    await expect(cover(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(shown).toHaveCount(0);
    await blank(page, PRINTED, '255,255,255');
    await layers();

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Share markings' }).click();
    const file = JSON.parse(await (await (await download).createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString())) as { pages: { page: number; items: Item[] }[] };
    expect(file.pages).toEqual([{ page: 1, items: await whiteout(page) }]);
    // And comes back from such a file, on a layer of its own (the file names all three layers that were showing).
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Import markings' }).click();
    await (await chooser).setFiles({ name: 'markings.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
    await expect(toast(page)).toContainText('Added 1 marking on 3 new layers.');
    await expect(cover(page)).toHaveCount(2);
  });

  test('is saved, and shows in the page overview and after coming back', async ({ page }) => {
    await paint(page);
    await stopAnnotating(page);
    await expect.poll(() => whiteout(page)).toHaveLength(1);
    await page.reload();
    await ready(page);
    await expect(cover(page)).toHaveCount(1);
    await blank(page, PRINTED, '255,255,255');
    await page.locator('.page-count').click();
    await expect(page.locator('.overview .thumb').first().locator('.ink-cover > path')).toHaveCount(1);
  });

  test('a held line is ruled straight; a ring is left as painted', async ({ page, cdp }) => {
    await take(page, 'w');
    const live = page.locator('.stage .ink-cover defs path');
    const rough = line([200, 600], [500, 606]);
    await page.mouse.move(...rough[0]);
    await page.mouse.down();
    for (const p of rough.slice(1)) await page.mouse.move(...p);
    await expect(live).toHaveAttribute('d', RULED);
    await page.mouse.up();
    await expect(cover(page)).toHaveCount(1);
    await expect(cover(page)).toHaveAttribute('d', RULED);
    expect((await whiteout(page))[0]).toMatchObject({ straight: true, width: 11 });
    expect((await whiteout(page))[0].points).toHaveLength(4);

    // A box or a ring of white-out would cover nothing.
    const ring = circle(400, 800, 90, 60);
    await pen(cdp, 'down', ring[0]);
    for (const p of ring.slice(1)) await pen(cdp, 'move', p);
    await page.waitForTimeout(800);
    await pen(cdp, 'up', ring[ring.length - 1]);
    await expect(cover(page)).toHaveCount(2);
    await expect(cover(page).nth(1)).toHaveAttribute('d', /Q/);
  });

  test('the stylus paints with it as it writes with the pen: no palm, no finger, and its eraser end erases', async ({ page, cdp }) => {
    await take(page, 'w');
    await pen(cdp, 'hover', [300, 640]);
    await expect(page.locator('.hover-mark .whiteout-reach')).toHaveCount(1);
    await penStroke(cdp, line([200, 600], [500, 604]));
    await expect(cover(page)).toHaveCount(1);
    // As wide all along, however hard the stylus presses.
    const [painted] = await whiteout(page);
    expect(painted.pressure).toBeUndefined();
    expect(painted.width).toBe(11);

    // A hand that lands beside the working stylus, and a finger at any time, leave the page alone.
    const slide = async (y: number) => {
      await touch(cdp, 'touchStart', [[200, y]]);
      for (let x = 220; x <= 400; x += 20) await touch(cdp, 'touchMove', [[x, y]]);
      await touch(cdp, 'touchEnd', []);
    };
    await slide(700);
    await page.waitForTimeout(700);
    await slide(760);
    await expect(cover(page)).toHaveCount(1);
    expect(await storedItems(page, 1)).toHaveLength(1);
    await expect(inHand(page, 'White-out')).toHaveCount(1);

    // Holding the stylus still on white-out picks it up to move it, as the pen does with a line.
    await pen(cdp, 'down', [350, 602]);
    await expect(selection(page)).toHaveCount(1);
    for (let i = 1; i <= 10; i++) await pen(cdp, 'move', [350, 602 + i * 10]);
    await pen(cdp, 'up', [350, 702]);
    await expect(selection(page)).toHaveCount(0);
    await expect.poll(async () => (await whiteout(page))[0].points[1]).toBeGreaterThan(painted.points[1] + 50);

    // The side button, or the eraser end, erases with white-out in hand too.
    await eraserEnd(cdp, 'down', [350, 660]);
    await expect(page.locator('.palette').getByRole('button', { name: 'Eraser' })).toHaveClass(/is-on/);
    for (let y = 670; y <= 740; y += 10) await eraserEnd(cdp, 'move', [350, y]);
    await eraserEnd(cdp, 'up', [350, 740]);
    await expect(cover(page)).toHaveCount(0);
    await expect(inHand(page, 'White-out')).toHaveCount(1);
  });

  test('the pen rests on white-out without picking it up', async ({ page, cdp }) => {
    await paint(page);
    await take(page, 'p');
    await pen(cdp, 'down', [500, 300]);
    await page.waitForTimeout(650);
    await expect(selection(page)).toHaveCount(0);
    await pen(cdp, 'up', [500, 300]);
    await expect(strokes(page)).toHaveCount(1);
    await expect(cover(page)).toHaveCount(1);
  });

  test('is never in hand when marking starts: a stylus that comes back writes with the pen', async ({ page, cdp }) => {
    await take(page, 'w');
    await page.getByRole('button', { name: 'Done annotating' }).click();
    await expect(page.locator('.palette')).toHaveCount(0);
    await penStroke(cdp, line([200, 600], [500, 640]));
    await expect(inHand(page, 'Pen')).toHaveCount(1);
    await expect(strokes(page)).toHaveCount(1);
    await expect(cover(page)).toHaveCount(0);

    // Nor after the app was closed with it in hand.
    await take(page, 'w');
    await expect.poll(() => rememberedTool(page)).toBe('whiteout');
    await page.reload();
    await ready(page);
    await penStroke(cdp, line([200, 700], [500, 740]));
    await expect(inHand(page, 'Pen')).toHaveCount(1);
    // It keeps its place on the palette, one tap away.
    await expect(page.locator('.palette').getByRole('button', { name: 'White-out' })).toHaveAttribute('aria-pressed', 'false');
    await expect(strokes(page)).toHaveCount(2);
    await expect(cover(page)).toHaveCount(0);
    // The Annotate button starts with the pen as well.
    await take(page, 'w');
    await stopAnnotating(page);
    await page.locator('.topbar').getByRole('button', { name: 'Annotate', exact: true }).click();
    await expect(inHand(page, 'Pen')).toHaveCount(1);
  });

  test('Copy bars copies the page as it looks, with the white-out in the picture', async ({ page }) => {
    await paint(page);
    await take(page, 'p');
    await drag(page, [500, 285], [540, 315]);
    await take(page, 'b');
    await drag(page, [380, 262], [620, 338]);
    await expect(toast(page)).toContainText('Copied');
    await turn(page, 'ArrowRight', '2');
    const there = await colours(page, PRINTED);
    await page.getByRole('button', { name: 'More tools and palette options' }).click();
    await page.getByRole('menuitem', { name: /^Paste/ }).click();
    await expect(strokes(page)).toHaveCount(1);
    // The pen line comes along as a marking. The white-out is in the picture: a marking would lie under the picture, unseen.
    await expect.poll(async () => (await storedItems(page, 2)).map((i) => (i.type === 'stroke' ? i.tool : i.type))).toEqual(['image', 'pen']);
    await aside(page);
    const pasted = await colours(page, { x: 420, y: 296, width: 60, height: 8 });
    expect(pasted).toEqual({ '255,255,255': 480 });
    expect(there).not.toEqual({ '255,255,255': PRINTED.width * PRINTED.height });
    expect((await colours(page, { x: 505, y: 296, width: 30, height: 8 }))[INK]).toBeGreaterThan(4);
  });

  test('an exported PDF has it in white, over the print and under the ink', async ({ page, browser, baseURL }) => {
    await take(page, 'p');
    await drag(page, [440, 270], [440, 330]);
    await paint(page);
    await take(page, 'p');
    await drag(page, [540, 270], [540, 330]);
    await stopAnnotating(page);
    await expect.poll(async () => (await storedItems(page, 1)).length).toBe(3);

    const { bytes } = await exportPdf(page, 'current');
    const [exported] = (await PDFDocument.load(bytes)).getPages();
    const drawn = drawing(exported);
    const white = drawn.indexOf('\n1 1 1 RG');
    const ink = drawn.search(/\n0\.1215\d* 0\.1254\d* 0\.1372\d* RG/);
    expect(white, 'a white stroke').toBeGreaterThan(-1);
    expect(drawn.indexOf('\n1 1 1 RG', white + 1), 'only one').toBe(-1);
    expect(ink, 'the ink comes after the white').toBeGreaterThan(white);
    // Nothing see-through is needed for it.
    expect(drawn.slice(white, ink)).not.toMatch(/ gs\n/);

    // Any reader shows the copy as this app shows the page.
    const context = await browser.newContext({ baseURL, viewport: { width: 820, height: 1180 }, hasTouch: true, serviceWorkers: 'block' });
    const copy = await context.newPage();
    await openScore(copy, { name: 'copy.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
    await expect(copy.locator('.stage .ink-cover')).toHaveCount(0);
    await blank(copy, { x: 455, y: 296, width: 70, height: 8 }, '255,255,255');
    expect((await colours(copy, { x: 434, y: 298, width: 12, height: 4 }))[INK]).toBeGreaterThan(4);
    expect((await colours(copy, { x: 534, y: 298, width: 12, height: 4 }))[INK]).toBeGreaterThan(4);
    await context.close();
  });

  test('print has it in white, over the print and under the ink', async ({ page }) => {
    await paint(page);
    await take(page, 'p');
    await drag(page, [540, 270], [540, 330]);
    await stopAnnotating(page);
    await expect.poll(async () => (await storedItems(page, 1)).length).toBe(2);
    await page.evaluate(() => {
      const w = window as unknown as { printed: number };
      w.printed = 0;
      window.print = () => {
        w.printed++;
      };
    });
    await menuItem(page, 'Print');
    await page.getByRole('spinbutton', { name: 'First page' }).fill('1');
    await page.getByRole('spinbutton', { name: 'Last page' }).fill('1');
    await page.locator('.menu-export').getByRole('button', { name: 'Print' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed), { timeout: 30_000 }).toBe(1);

    // The sheet that goes to the printer, looked at where the screen shows these parts of the page.
    const sheet = (await page.locator('.stage .sheet').boundingBox())!;
    const onPaper = (clip: Clip) =>
      page.evaluate(
        ({ clip, sheet }) => {
          const img = document.querySelector<HTMLImageElement>('.print-sheets img')!;
          const k = img.naturalWidth / sheet.width;
          const canvas = new OffscreenCanvas(Math.round(clip.width * k), Math.round(clip.height * k));
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(img, -Math.round((clip.x - sheet.x) * k), -Math.round((clip.y - sheet.y) * k));
          const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
          let white = 0;
          let dark = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255) white++;
            else if (data[i] < 90) dark++;
          }
          return { all: data.length / 4, white, dark };
        },
        { clip, sheet },
      );
    const covered = await onPaper({ x: 420, y: 297, width: 100, height: 6 });
    expect(covered.white).toBe(covered.all);
    expect((await onPaper({ x: 534, y: 298, width: 12, height: 4 })).dark, 'the pen line over it').toBeGreaterThan(10);
    expect((await onPaper({ ...PRINTED, y: 380, height: 40 })).dark, 'the music elsewhere').toBeGreaterThan(100);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });

  test('the palette has it within reach, and it paints', async ({ page }) => {
    await openScore(page);
    await page.keyboard.press('w');
    await expect(inHand(page, 'White-out')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.annotate-hint')).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: 'More tools and palette options' }).click();
    const tile = page.locator('.tool-tile', { hasText: 'White-out' });
    await expect(tile).toBeInViewport({ ratio: 1 });
    await expect(tile).toHaveAttribute('aria-pressed', 'true');
    // Every tile has its name on show in full, four to a row.
    const cramped = await page.locator('.tool-tile span').evaluateAll((names) => names.filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent));
    expect(cramped).toEqual([]);
    await page.keyboard.press('Escape');

    const sheet = (await page.locator('.stage .sheet').boundingBox())!;
    const at = (x: number, y: number): Point => [sheet.x + sheet.width * x, sheet.y + sheet.height * y];
    await drag(page, at(0.3, 0.4), at(0.7, 0.4));
    await expect(cover(page)).toHaveCount(1);
    await expect.poll(() => whiteout(page)).toHaveLength(1);
  });
});

/** The tool the app would start with next time, as it is saved on the device. */
const rememberedTool = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string | undefined>((resolve) => {
        const opening = indexedDB.open('leggio');
        opening.onsuccess = () => {
          const reading = opening.result.transaction('kv').objectStore('kv').get('pen') as IDBRequest<{ tool?: string } | undefined>;
          reading.onsuccess = () => {
            opening.result.close();
            resolve(reading.result?.tool);
          };
        };
      }),
  );

/** Everything drawn on a page of a PDF, as its content streams say it. */
function drawing(page: PDFPage) {
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => page.doc.context.lookup(ref)) : [contents];
  return streams.map((stream) => Buffer.from(decodePDFRawStream(stream as PDFRawStream).decode()).toString('latin1')).join('\n');
}

/** The stylus with its side button held, or turned over to its eraser end. */
const eraserEnd = (cdp: CDPSession, what: 'down' | 'move' | 'up', [x, y]: Point) =>
  cdp.send('Input.dispatchMouseEvent', {
    type: what === 'down' ? 'mousePressed' : what === 'up' ? 'mouseReleased' : 'mouseMoved',
    x,
    y,
    button: 'right',
    buttons: what === 'up' ? 0 : 2,
    clickCount: 1,
    pointerType: 'pen',
    force: 0.5,
  });
