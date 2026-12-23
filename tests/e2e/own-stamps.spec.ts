import type { Locator, Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { readFile } from 'node:fs/promises';
import { FULL, MAX_OWN_STAMPS, REFUSALS } from '../../src/ownStamps';
import type { CustomStamp, Item } from '../../src/types';
import { PHONE, addPdfs, chooseSetting, drag, expect, highlights, openScore, penStroke, ready, scan, showBars, stored, storedItems, strokes, take, test, toast } from './helpers';

const BLACK = '#1f2023';
const YELLOW = '#ffd60a';

const saveAsStamp = (page: Page) => page.locator('.sel-actions').getByRole('button', { name: 'Save as stamp' });
const tray = (page: Page) => page.locator('.tray-stamps');
/** The stamps of your own in the full set, and in the row of recent ones. */
const yours = (page: Page) => page.locator('.stamp-group-own');
const recent = (page: Page) => page.locator('.stamp-recent');
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });

/** Read or write something the library keeps besides scores, behind the app's back. */
const kept = <T,>(page: Page, key: string, value?: T) =>
  page.evaluate(
    async ([key, value]) => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const q = indexedDB.open('leggio');
        q.onsuccess = () => resolve(q.result);
      });
      const tx = db.transaction('kv', value === undefined ? 'readonly' : 'readwrite');
      const q = value === undefined ? tx.objectStore('kv').get(key) : tx.objectStore('kv').put(value, key);
      const result = await new Promise<unknown>((resolve) => (tx.oncomplete = () => resolve(q.result)));
      db.close();
      return result as T | undefined;
    },
    [key, value] as const,
  );
/** The stamps of your own as they are saved on the device. */
const savedStamps = async (page: Page) => (await kept<CustomStamp[]>(page, 'customStamps')) ?? [];

/** Put markings on the first page behind the app's back, and open it again. With `markScale`, the score gets that marking size. */
async function mark(page: Page, items: Item[], markScale = 1) {
  const [score] = (await stored(page)).scores;
  await page.evaluate(
    async ([record, score]) => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const q = indexedDB.open('leggio');
        q.onsuccess = () => resolve(q.result);
      });
      const tx = db.transaction(['annotations', 'scores'], 'readwrite');
      tx.objectStore('annotations').put(record);
      tx.objectStore('scores').put(score);
      await new Promise((resolve) => (tx.oncomplete = resolve));
      db.close();
    },
    [{ scoreId: score.id, page: 1, items }, { ...score, markScale }] as const,
  );
  await page.reload();
  await ready(page);
}

/** Circle everything in a box with the select tool. */
async function circle(page: Page, x0: number, y0: number, x1: number, y1: number) {
  await take(page, 'v');
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  for (const [x, y] of [[x1, y0], [x1, y1], [x0, y1], [x0, y0]]) await page.mouse.move(x, y, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator('.sel-box')).toHaveCount(1);
}

/** A sign of two pen lines, drawn and selected. `k` makes everything smaller, for a phone. */
async function sign(page: Page, k = 1) {
  await take(page, 'p');
  await drag(page, [200 * k, 300 * k], [260 * k, 300 * k]);
  await drag(page, [200 * k, 320 * k], [260 * k, 340 * k]);
  await expect(strokes(page)).toHaveCount(2);
  await circle(page, 170 * k, 270 * k, 290 * k, 370 * k);
}

/** Draw the sign and keep it as a stamp. */
async function saveSign(page: Page, k = 1) {
  await sign(page, k);
  await saveAsStamp(page).click();
  await expect(toast(page)).toContainText('Saved to your stamps.');
  await expect.poll(async () => (await savedStamps(page)).length).toBe(1);
}

/** The stamp tray with the full set open. */
async function openAll(page: Page) {
  await take(page, 's');
  if (!(await page.locator('.stamp-all').count())) await recent(page).getByRole('button', { name: 'All' }).click();
  await expect(page.locator('.stamp-all')).toBeVisible();
}

/** The box around some markings together, on screen: all of them, or only the `last` few. */
const boxOf = (marks: Locator, last = 0) =>
  marks.evaluateAll((all, last) => {
    const boxes = all.slice(-last).map((el) => el.getBoundingClientRect());
    const x0 = Math.min(...boxes.map((b) => b.left));
    const y0 = Math.min(...boxes.map((b) => b.top));
    const x1 = Math.max(...boxes.map((b) => b.right));
    const y1 = Math.max(...boxes.map((b) => b.bottom));
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  }, last);

const line = (id: string, points: number[], more: Partial<Item> = {}): Item => ({ id, type: 'stroke', tool: 'pen', color: BLACK, width: 2, points, layer: 'mine', ...more }) as Item;
/** A stamp of your own as storage holds it. */
const ownStamp = (n: number): CustomStamp => ({ id: `own${n}`, name: `Your stamp ${n}`, items: [{ id: `line${n}`, type: 'stroke', tool: 'pen', color: BLACK, width: 2, points: [-10, -n / 4, 10, n / 4] }] });

test.describe('a stamp of your own', () => {
  test.use({ strictConsole: true });

  test('is made from what is selected, shows in the tray, and goes down with one tap that one undo takes back', async ({ page }) => {
    await openScore(page);
    await sign(page);
    const drawn = await boxOf(strokes(page));
    await saveAsStamp(page).click();
    await expect(toast(page)).toHaveText(/^Saved to your stamps\./);

    // It is kept for the whole library: its shapes around the middle of their box, with their colour and width, on no layer.
    await expect.poll(async () => (await savedStamps(page)).length).toBe(1);
    const [saved] = await savedStamps(page);
    expect(saved.name).toBe('Your stamp 1');
    expect(saved.items).toHaveLength(2);
    for (const item of saved.items) expect(item).toMatchObject({ type: 'stroke', tool: 'pen', color: BLACK, width: 2 });
    expect(saved.items.every((item) => !('layer' in item))).toBe(true);
    const xs = saved.items.flatMap((item) => (item.type === 'stroke' ? item.points.filter((_, i) => i % 2 === 0) : []));
    const ys = saved.items.flatMap((item) => (item.type === 'stroke' ? item.points.filter((_, i) => i % 2 === 1) : []));
    expect(Math.min(...xs) + Math.max(...xs)).toBeCloseTo(0, 1);
    expect(Math.min(...ys) + Math.max(...ys)).toBeCloseTo(0, 1);
    // Nothing on the page changed by saving it.
    expect(await storedItems(page, 1)).toHaveLength(2);

    // In the tray it is among the recent stamps and in hand, drawn from its two lines.
    await take(page, 's');
    // The message does not lie over the tray it speaks of.
    await expect(toast(page).locator('span')).toHaveCount(0);
    const mine = recent(page).getByRole('radio', { name: 'Your stamp 1' });
    await expect(mine).toBeChecked();
    await expect(mine.locator('svg path')).toHaveCount(2);
    // The full set has yours first.
    await recent(page).getByRole('button', { name: 'All' }).click();
    await expect(page.locator('.stamp-all .stamp-group-name').first()).toHaveText('Yours');
    await expect(yours(page).getByRole('radio')).toHaveCount(1);
    await expect(yours(page).getByRole('radio', { name: 'Your stamp 1' }).locator('svg path')).toHaveCount(2);
    await yours(page).getByRole('radio', { name: 'Your stamp 1' }).click();
    await expect(page.locator('.stamp-all')).toHaveCount(0);

    // One tap puts the whole sign down, its middle where the tap was, as big as it was drawn.
    await page.mouse.click(500, 700);
    await expect(strokes(page)).toHaveCount(4);
    const placed = await boxOf(strokes(page), 2);
    expect(Math.abs(placed.cx - 500)).toBeLessThan(1.5);
    expect(Math.abs(placed.cy - 700)).toBeLessThan(1.5);
    expect(Math.abs(placed.w - drawn.w)).toBeLessThan(1);
    expect(Math.abs(placed.h - drawn.h)).toBeLessThan(1);
    // What is on the page are ordinary lines, each its own, on the layer being drawn on.
    await expect.poll(async () => (await storedItems(page, 1)).length).toBe(4);
    const items = await storedItems(page, 1);
    for (const item of items.slice(2)) expect(item).toMatchObject({ type: 'stroke', tool: 'pen', color: BLACK, width: 2, layer: 'mine' });
    expect(new Set(items.map((item) => item.id)).size).toBe(4);

    // It took one step, which undo takes back and redo makes again.
    await undo(page).click();
    await expect(strokes(page)).toHaveCount(2);
    await expect.poll(async () => (await storedItems(page, 1)).length).toBe(2);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(strokes(page)).toHaveCount(4);
    // And it can go down again and again.
    await page.mouse.click(300, 800);
    await expect(strokes(page)).toHaveCount(6);
  });

  test('the message offers to use it straight away, and a stylus puts it down', async ({ page, cdp }) => {
    await openScore(page);
    await sign(page);
    await saveAsStamp(page).click();
    await toast(page).getByRole('button', { name: 'Use it' }).click();
    await expect(tray(page)).toBeVisible();
    await expect(page.locator('.sel-box')).toHaveCount(0);
    await expect(recent(page).getByRole('radio', { name: 'Your stamp 1' })).toBeChecked();
    // A finger chooses a stamp in the tray. (On the page it only turns and zooms, as fingers do not draw.)
    await recent(page).getByRole('radio').first().tap();
    await expect(recent(page).getByRole('radio').first()).toBeChecked();
    await recent(page).getByRole('radio', { name: 'Your stamp 1' }).tap();
    await expect(recent(page).getByRole('radio', { name: 'Your stamp 1' })).toBeChecked();
    await penStroke(cdp, [[480, 620]]);
    await expect(strokes(page)).toHaveCount(4);
    const placed = await boxOf(strokes(page), 2);
    expect(Math.abs(placed.cx - 480)).toBeLessThan(1.5);
    expect(Math.abs(placed.cy - 620)).toBeLessThan(1.5);
  });

  test('follows the stamp size in hand', async ({ page }) => {
    await openScore(page);
    await sign(page);
    const drawn = await boxOf(strokes(page));
    await saveAsStamp(page).click();
    await take(page, 's');
    // Large stamps are 26 where medium ones are 18.
    await page.getByRole('button', { name: /^Stamps\. Tap again for sizes/ }).click();
    await page.getByRole('radio', { name: 'Large', exact: true }).click();
    await page.mouse.click(500, 700);
    await expect(strokes(page)).toHaveCount(4);
    const large = await boxOf(strokes(page), 2);
    // The lines are thicker too, so only their middles are 26/18 further apart.
    const thick = await strokes(page).nth(2).getAttribute('stroke-width');
    expect(Number(thick)).toBeCloseTo((2 * 26) / 18, 1);
    expect(large.w / drawn.w).toBeCloseTo(26 / 18, 1);
    expect(large.h / drawn.h).toBeCloseTo(26 / 18, 1);
    expect(Math.abs(large.cx - 500)).toBeLessThan(1.5);

    // Saved with large stamps in hand, it goes down as it was drawn.
    await circle(page, 170, 270, 290, 370);
    await saveAsStamp(page).click();
    await toast(page).getByRole('button', { name: 'Use it' }).click();
    await page.mouse.click(300, 900);
    await expect(strokes(page)).toHaveCount(6);
    const same = await boxOf(strokes(page), 2);
    expect(Math.abs(same.w - drawn.w)).toBeLessThan(1);
    expect(Math.abs(same.h - drawn.h)).toBeLessThan(1);
  });

  test('follows the marking size of the score: text and stamps in it stay as big as the lines beside them', async ({ page }) => {
    await openScore(page);
    const drawn: Item[] = [
      line('pen', [150, 200, 200, 200]),
      { id: 'words', type: 'text', x: 150, y: 230, text: 'vib.', size: 14, color: BLACK, layer: 'mine' },
      { id: 'bow', type: 'stamp', kind: 'downbow', x: 220, y: 225, size: 18, color: BLACK, layer: 'mine' },
    ];
    // On this score stamps and text show one and a half times their saved size.
    await mark(page, drawn, 1.5);
    const marks = page.locator('.stage .ink-main > :is(path, text, g):not(.sel, .hover-mark)');
    await expect(marks).toHaveCount(3);
    const before = await boxOf(marks);
    const box = (await page.locator('.stage .sheet').first().boundingBox())!;
    const at = (x: number, y: number): [number, number] => [box.x + (x / 595) * box.width, box.y + (y / 842) * box.height];
    await circle(page, ...at(120, 170), ...at(300, 260));
    await saveAsStamp(page).click();
    await toast(page).getByRole('button', { name: 'Use it' }).click();
    await page.mouse.click(...at(400, 500));
    await expect(marks).toHaveCount(6);
    // Here it goes down just as it was drawn.
    const placed = await boxOf(marks, 3);
    expect(Math.abs(placed.w - before.w)).toBeLessThan(1);
    expect(Math.abs(placed.h - before.h)).toBeLessThan(1);
    expect(Math.abs(placed.cx - at(400, 500)[0])).toBeLessThan(1.5);
    // And is saved as the page saves any marking: text and stamps at their own size, which the score's marking size then multiplies.
    await expect.poll(async () => (await storedItems(page, 1)).length).toBe(6);
    const [pen, words, bow] = (await storedItems(page, 1)).slice(3) as [Extract<Item, { type: 'stroke' }>, Extract<Item, { type: 'text' }>, Extract<Item, { type: 'stamp' }>];
    expect(pen.points[2] - pen.points[0]).toBeCloseTo(50, 1);
    expect(pen.width).toBeCloseTo(2, 2);
    expect(words).toMatchObject({ type: 'text', text: 'vib.' });
    expect(words.size).toBeCloseTo(14, 2);
    expect(words.x - pen.points[0]).toBeCloseTo(0, 1);
    expect(words.y - pen.points[1]).toBeCloseTo(30, 1);
    expect(bow).toMatchObject({ type: 'stamp', kind: 'downbow' });
    expect(bow.size).toBeCloseTo(18, 2);
    // The stamp itself holds the sign as it would be on a score at 100%: two thirds of what was drawn here.
    const [saved] = await savedStamps(page);
    const [line0, text0] = saved.items as [Extract<Item, { type: 'stroke' }>, Extract<Item, { type: 'text' }>];
    expect(line0.points[2] - line0.points[0]).toBeCloseTo(50 / 1.5, 1);
    expect(text0.size).toBeCloseTo(14, 2);
  });

  test('is there after a reload, and in another score', async ({ page }) => {
    await page.goto('./');
    await addPdfs(page, [await scan('Brahms'), await scan('Dvořák')]);
    await ready(page);
    await page.locator('.gesture-hint button').click();
    await expect(page.locator('.tab.is-active')).toHaveText('Brahms');
    await saveSign(page);
    // Wait until the pen is remembered with it in hand.
    await expect.poll(async () => (await kept<{ stampKind: string }>(page, 'pen'))?.stampKind).toMatch(/^custom:/);

    await page.reload();
    await ready(page);
    await openAll(page);
    await expect(yours(page).getByRole('radio', { name: 'Your stamp 1' })).toBeChecked();
    await expect(recent(page).getByRole('radio', { name: 'Your stamp 1' }).locator('svg path')).toHaveCount(2);

    await showBars(page);
    await page.locator('.tab', { hasText: 'Dvořák' }).click();
    await expect(page.locator('.tab.is-active')).toHaveText('Dvořák');
    await ready(page);
    await take(page, 's');
    await expect(recent(page).getByRole('radio', { name: 'Your stamp 1' })).toBeChecked();
    await expect(strokes(page)).toHaveCount(0);
    await page.mouse.click(400, 500);
    await expect(strokes(page)).toHaveCount(2);
    await expect.poll(async () => (await stored(page)).annotations.map((a) => a.items.length)).toEqual([2, 2]);
  });

  test('another window gets it without a reload, and loses it when it is removed', async ({ page, pageErrors }) => {
    await openScore(page);
    const other = await page.context().newPage();
    other.on('pageerror', (e) => pageErrors.push(e.message));
    await other.goto('./');
    await ready(other);
    await openAll(other);
    await expect(yours(other).getByRole('radio')).toHaveCount(0);
    await expect(yours(other)).toContainText('None yet. Select something you drew, then tap Save as stamp.');

    await saveSign(page);
    await expect(yours(other).getByRole('radio', { name: 'Your stamp 1' })).toBeVisible();
    await expect(yours(other).getByRole('radio', { name: 'Your stamp 1' }).locator('svg path')).toHaveCount(2);
    // The other window takes it in hand and puts it down.
    await yours(other).getByRole('radio', { name: 'Your stamp 1' }).click();
    await other.mouse.click(500, 700);
    await expect(strokes(other)).toHaveCount(4);
    await expect(strokes(page)).toHaveCount(4);

    // Removed in the first window, it leaves the other's tray and hand. What it put down stays.
    await openAll(page);
    await yours(page).getByRole('button', { name: 'Edit your stamps' }).click();
    await yours(page).getByRole('button', { name: 'Remove Your stamp 1' }).click();
    await expect(recent(other).locator('.stamp-own')).toHaveCount(0);
    await expect(recent(other).getByRole('radio', { checked: true })).toHaveCount(1);
    await other.mouse.click(300, 900);
    await expect(other.locator('.stage .ink-main > g')).toHaveCount(1);
    await expect(strokes(other)).toHaveCount(4);
    // And Undo in the first brings it back in both.
    await toast(page).getByRole('button', { name: 'Undo' }).click();
    await recent(other).getByRole('button', { name: 'All' }).click();
    await expect(yours(other).getByRole('radio', { name: 'Your stamp 1' })).toBeVisible();
    await other.close();
  });

  test('is removed in the tray, with Undo in the message', async ({ page }) => {
    await openScore(page);
    await saveSign(page);
    await page.mouse.click(600, 500);
    await page.mouse.click(230, 300);
    await expect(page.locator('.sel-box')).toHaveCount(1);
    await saveAsStamp(page).click();
    await expect.poll(async () => (await savedStamps(page)).map((s) => s.name)).toEqual(['Your stamp 1', 'Your stamp 2']);
    await openAll(page);
    await expect(yours(page).getByRole('radio')).toHaveCount(2);
    await expect(recent(page).getByRole('radio', { name: 'Your stamp 2' })).toBeChecked();
    const row = await recent(page).getByRole('radio').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')));

    // Tidying up: every stamp of yours is then a button that removes it.
    await yours(page).getByRole('button', { name: 'Edit your stamps' }).click();
    await expect(yours(page)).toContainText('Tap a stamp to remove it.');
    await expect(yours(page).getByRole('radio')).toHaveCount(0);
    await yours(page).getByRole('button', { name: 'Remove Your stamp 1' }).click();
    await expect(toast(page)).toContainText('Removed “Your stamp 1” from your stamps.');
    await expect(yours(page).locator('.stamp-own')).toHaveCount(1);
    await expect(recent(page).getByRole('radio', { name: 'Your stamp 1' })).toHaveCount(0);
    await expect.poll(async () => (await savedStamps(page)).map((s) => s.name)).toEqual(['Your stamp 2']);

    // Undo puts it back where it was: first of yours, and in its place among the recent ones.
    await toast(page).getByRole('button', { name: 'Undo' }).click();
    await expect(yours(page).locator('.stamp-own')).toHaveCount(2);
    await expect.poll(async () => (await savedStamps(page)).map((s) => s.name)).toEqual(['Your stamp 1', 'Your stamp 2']);
    expect(await recent(page).getByRole('radio').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))).toEqual(row);

    // The one in hand can go too: a built-in stamp is in hand after it. Without Undo it stays gone.
    await yours(page).getByRole('button', { name: 'Remove Your stamp 2' }).click();
    await expect(recent(page).getByRole('radio', { checked: true })).toHaveCount(1);
    await expect(recent(page).locator('.stamp-own.is-on')).toHaveCount(0);
    await yours(page).getByRole('button', { name: 'Done editing your stamps' }).click();
    await expect(yours(page).getByRole('radio')).toHaveCount(1);
    await page.reload();
    await ready(page);
    await openAll(page);
    await expect(yours(page).getByRole('radio')).toHaveCount(1);
    await expect(yours(page).getByRole('radio', { name: 'Your stamp 1' })).toBeVisible();
    // With the last one removed there is nothing left to tidy.
    await yours(page).getByRole('button', { name: 'Edit your stamps' }).click();
    await yours(page).getByRole('button', { name: 'Remove Your stamp 1' }).click();
    await expect(yours(page)).toContainText('None yet.');
    await expect(yours(page).getByRole('button')).toHaveCount(0);
    expect(await savedStamps(page)).toEqual([]);
  });

  test('leaves out what a stamp cannot hold, says so, and is not offered for those alone', async ({ page }) => {
    await openScore(page);
    const dot = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    await mark(page, [
      line('pen', [150, 200, 200, 200]),
      { id: 'words', type: 'text', x: 150, y: 230, text: 'vib.', size: 14, color: BLACK, layer: 'mine' },
      { id: 'bow', type: 'stamp', kind: 'downbow', x: 220, y: 225, size: 18, color: BLACK, layer: 'mine' },
      { id: 'glow', type: 'stroke', tool: 'highlighter', color: YELLOW, width: 13, points: [150, 250, 230, 250], layer: 'mine' },
      { id: 'note', type: 'note', x: 260, y: 200, size: 18, text: 'Watch', layer: 'mine' },
      { id: 'white', type: 'stroke', tool: 'whiteout', color: '#ffffff', width: 11, points: [150, 270, 230, 270], straight: true, layer: 'mine' },
      { id: 'cut', type: 'cut', x: 150, y: 285, w: 80, h: 20, layer: 'mine' },
      { id: 'picture', type: 'image', x: 240, y: 240, w: 20, h: 20, src: dot, layer: 'mine' },
      { id: 'far', type: 'note', x: 450, y: 600, size: 18, text: 'Alone', layer: 'mine' },
    ]);
    await expect(strokes(page)).toHaveCount(1);
    const box = (await page.locator('.stage .sheet').first().boundingBox())!;
    const at = (x: number, y: number): [number, number] => [box.x + (x / 595) * box.width, box.y + (y / 842) * box.height];
    await circle(page, ...at(120, 170), ...at(300, 330));
    await saveAsStamp(page).click();
    await expect(toast(page)).toContainText('Saved to your stamps, without the notes, cuts, white-out and pasted pictures: a stamp cannot hold those.');
    await expect.poll(async () => (await savedStamps(page)).length).toBe(1);
    const [saved] = await savedStamps(page);
    // Named after its words.
    expect(saved.name).toBe('vib.');
    expect(saved.items.map((item) => (item.type === 'stroke' ? item.tool : item.type))).toEqual(['pen', 'text', 'stamp', 'highlighter']);
    // Everything is still on the page.
    expect(await storedItems(page, 1)).toHaveLength(9);

    // The preview draws every kind, the pale highlighting with a dark edge so that it shows.
    await openAll(page);
    const glyph = yours(page).getByRole('radio', { name: 'vib.' }).locator('svg');
    await expect(glyph.locator('text')).toHaveCount(1);
    await expect(glyph.locator('.own-edge path')).toHaveCount(1);
    await expect(glyph.locator('.own-edge')).toHaveAttribute('filter', /^url\(#edge\w+\)$/);
    expect(await glyph.locator('filter').getAttribute('id')).toBe((await glyph.locator('.own-edge').getAttribute('filter'))!.slice(5, -1));

    // Put down, it is those four markings again: the highlighting under the notes like any other.
    await yours(page).getByRole('radio', { name: 'vib.' }).click();
    await page.mouse.click(...at(400, 400));
    await expect(highlights(page)).toHaveCount(2);
    await expect.poll(async () => (await storedItems(page, 1)).length).toBe(13);
    expect((await storedItems(page, 1)).slice(9).map((item) => (item.type === 'stroke' ? item.tool : item.type))).toEqual(['pen', 'text', 'stamp', 'highlighter']);
    await undo(page).click();
    await expect.poll(async () => (await storedItems(page, 1)).length).toBe(9);

    // A note by itself can be copied or deleted, not saved as a stamp.
    await take(page, 'v');
    await page.mouse.click(...at(450, 600));
    await expect(page.locator('.sel-actions').getByRole('button', { name: 'Copy' })).toBeVisible();
    await expect(saveAsStamp(page)).toHaveCount(0);
    await page.mouse.click(...at(175, 200));
    await expect(saveAsStamp(page)).toBeVisible();
  });

  test('says when a drawing is too big for a stamp, and saves nothing', async ({ page }) => {
    await openScore(page);
    await take(page, 'p');
    await drag(page, [100, 300], [700, 320]);
    await take(page, 'v');
    await page.mouse.click(400, 310);
    await saveAsStamp(page).click();
    await expect(toast(page)).toHaveText(REFUSALS.big);
    await take(page, 's');
    await expect(recent(page).locator('.stamp-own')).toHaveCount(0);
    expect(await savedStamps(page)).toEqual([]);
  });

  test(`stops at ${MAX_OWN_STAMPS}, and says how to make room`, async ({ page }) => {
    await openScore(page);
    await kept(page, 'customStamps', Array.from({ length: MAX_OWN_STAMPS - 1 }, (_, n) => ownStamp(n + 1)));
    await page.reload();
    await ready(page);
    // One more still fits.
    await sign(page);
    await saveAsStamp(page).click();
    await expect(toast(page)).toContainText('Saved to your stamps.');
    await expect.poll(async () => (await savedStamps(page)).length).toBe(MAX_OWN_STAMPS);
    expect((await savedStamps(page))[MAX_OWN_STAMPS - 1].name).toBe(`Your stamp ${MAX_OWN_STAMPS}`);
    // The next does not, and nothing is lost for trying.
    await saveAsStamp(page).click();
    await expect(toast(page)).toHaveText(FULL);
    await openAll(page);
    await expect(yours(page).getByRole('radio')).toHaveCount(MAX_OWN_STAMPS);
    expect(await savedStamps(page)).toHaveLength(MAX_OWN_STAMPS);
    // Once one is removed there is room again.
    await yours(page).getByRole('button', { name: 'Edit your stamps' }).click();
    await yours(page).getByRole('button', { name: 'Remove Your stamp 3', exact: true }).click();
    await circle(page, 170, 270, 290, 370);
    await saveAsStamp(page).click();
    await expect(toast(page)).toContainText('Saved to your stamps.');
    await expect.poll(async () => (await savedStamps(page)).map((s) => s.name).slice(-2)).toEqual([`Your stamp ${MAX_OWN_STAMPS}`, 'Your stamp 3']);
  });

  test('is in a backup, and comes back with a restore', async ({ page }) => {
    await openScore(page);
    await saveSign(page);
    const [saved] = await savedStamps(page);
    await showBars(page);
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await page.getByText('Backup', { exact: true }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /Back up library/ }).click();
    const path = await (await download).path();
    const manifest = JSON.parse(strFromU8(unzipSync(new Uint8Array(await readFile(path)))['volti.json'])) as { customStamps: CustomStamp[] };
    expect(manifest.customStamps).toEqual([saved]);
    await page.keyboard.press('Escape');

    // Removed since, with another made in its place.
    await openAll(page);
    await yours(page).getByRole('button', { name: 'Edit your stamps' }).click();
    await yours(page).getByRole('button', { name: 'Remove Your stamp 1' }).click();
    await circle(page, 170, 270, 290, 310);
    await saveAsStamp(page).click();
    await expect.poll(async () => (await savedStamps(page)).length).toBe(1);
    const [later] = await savedStamps(page);
    expect(later.id).not.toBe(saved.id);

    // Restoring brings back the one that is missing and keeps the one that is here, without a reload.
    await showBars(page);
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Restore from backup' }).click();
    await (await chooser).setFiles(path);
    await page.getByRole('button', { name: 'Keep mine' }).click();
    await expect.poll(() => savedStamps(page)).toEqual([later, saved]);
    await page.keyboard.press('Escape');
    await openAll(page);
    await expect(yours(page).getByRole('radio')).toHaveCount(2);
    // It works as before.
    await yours(page).getByRole('radio').nth(1).click();
    await page.mouse.click(500, 800);
    await expect(strokes(page)).toHaveCount(4);
  });

  test('Back closes the full set, also while stamps are being removed, and leaves the tools out', async ({ page }) => {
    await openScore(page);
    await saveSign(page);
    await openAll(page);
    await yours(page).getByRole('button', { name: 'Edit your stamps' }).click();
    await expect(yours(page).getByRole('button', { name: 'Remove Your stamp 1' })).toBeVisible();
    await page.evaluate(() => history.back());
    await expect(page.locator('.stamp-all')).toHaveCount(0);
    await expect(tray(page)).toBeVisible();
    await expect(page.locator('.palette')).toBeVisible();
    // Opened again it is not still removing.
    await recent(page).getByRole('button', { name: 'All' }).click();
    await expect(yours(page).getByRole('radio', { name: 'Your stamp 1' })).toBeVisible();
    expect(await savedStamps(page)).toHaveLength(1);
  });

  for (const paper of ['Sepia', 'Night']) {
    test(`shows on ${paper.toLowerCase()} paper as on white: the tray keeps its own colours`, async ({ page }) => {
      await openScore(page);
      await saveSign(page);
      await openAll(page);
      const button = yours(page).getByRole('radio', { name: 'Your stamp 1' });
      const colours = () => button.evaluate((b) => [getComputedStyle(b).backgroundColor, getComputedStyle(b.querySelector('path')!).stroke, getComputedStyle(b).filter]);
      const white = await colours();
      await page.getByRole('button', { name: 'Done annotating' }).click();
      await chooseSetting(page, 'Page colour', paper);
      await openAll(page);
      expect(await colours()).toEqual(white);
      // Dark lines on a light button.
      expect(white).toEqual(['rgb(250, 248, 242)', 'rgb(31, 32, 35)', 'none']);
      await button.click();
      await page.mouse.click(500, 700);
      await expect(strokes(page)).toHaveCount(4);
    });
  }
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE, strictConsole: true });

  test('a stamp of your own is saved, found in the tray and put down, with everything on the screen', async ({ page }) => {
    await openScore(page);
    const k = PHONE.width / 820;
    await sign(page, k);
    // The whole bar of things to do with the selection is on the screen.
    const onScreen = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
    };
    expect(await page.locator('.sel-actions').evaluate(onScreen)).toBe(true);
    await saveAsStamp(page).click();
    await expect(toast(page)).toContainText('Saved to your stamps.');
    await toast(page).getByRole('button', { name: 'Use it' }).click();
    await page.mouse.click(250, 420);
    await expect(strokes(page)).toHaveCount(4);
    const placed = await boxOf(strokes(page), 2);
    expect(Math.abs(placed.cx - 250)).toBeLessThan(1.5);
    expect(Math.abs(placed.cy - 420)).toBeLessThan(1.5);

    await recent(page).getByRole('button', { name: 'All' }).click();
    await yours(page).getByRole('button', { name: 'Edit your stamps' }).click();
    expect(await tray(page).evaluate(onScreen)).toBe(true);
    for (const part of [yours(page).locator('.stamp-own'), yours(page).locator('.chip'), yours(page).locator('.stamp-remove')]) expect(await part.first().evaluate(onScreen)).toBe(true);
    // Big enough for a finger.
    const size = (await yours(page).locator('.stamp-own').first().boundingBox())!;
    expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);
    await yours(page).locator('.stamp-own').first().tap();
    await expect(toast(page)).toContainText('Removed “Your stamp 1” from your stamps.');
    await toast(page).getByRole('button', { name: 'Undo' }).tap();
    await expect(yours(page).locator('.stamp-own')).toHaveCount(1);
  });
});
