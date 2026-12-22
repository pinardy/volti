import type { Page } from '@playwright/test';
import { attributes, expect, inHand, line, openScore, pen, penHeld, penStroke, RULED, strokes, take, tapWith, test, type Point } from './helpers';

test.beforeEach(({ page }) => openScore(page));

/** A stroke pressed harder and softer as it goes, as from a real stylus. */
const wave = (y: number): Point[] => Array.from({ length: 41 }, (_, i) => [200 + i * 8, y + Math.sin(i / 5) * 30]);
const pressure = (i: number) => 0.3 + 0.4 * Math.abs(Math.sin(i / 6));
const selection = (page: Page) => page.locator('.sel-box');
/** A wavy line with a place on it to press. */
const WAVY: Point[] = Array.from({ length: 31 }, (_, i) => [200 + i * 6, 300 + Math.sin(i / 4) * 20]);
const ON_IT = WAVY[15];

test('the stylus writes at once, with pressure, and a held line becomes a ruled one', async ({ page, cdp }) => {
  await expect(page.locator('.palette')).toHaveCount(0);
  const drawn = line([200, 300], [520, 304], 40);
  await pen(cdp, 'down', drawn[0]);
  for (const [i, p] of drawn.entries()) await pen(cdp, 'move', p, pressure(i));
  // Pressure makes a filled outline of it, until it is ruled.
  await expect(strokes(page)).not.toHaveAttribute('fill', 'none');
  await expect(strokes(page)).toHaveAttribute('d', RULED);
  await expect(strokes(page)).toHaveAttribute('fill', 'none');
  await expect(strokes(page)).toHaveAttribute('stroke', /^#/);
  await pen(cdp, 'up', drawn[drawn.length - 1]);
  await expect(page.locator('.palette')).toBeVisible();
  await expect(strokes(page)).toHaveCount(1);
  await expect(strokes(page)).toHaveAttribute('d', RULED);
  await expect(strokes(page)).toHaveAttribute('fill', 'none');
});

test('a stroke that is not held keeps the shape and pressure it was drawn with', async ({ page, cdp }) => {
  await pen(cdp, 'down', wave(400)[0]);
  for (const [i, p] of wave(400).entries()) await pen(cdp, 'move', p, pressure(i));
  await pen(cdp, 'up', wave(400)[40]);
  await expect(strokes(page)).toHaveCount(1);
  await expect(strokes(page)).not.toHaveAttribute('fill', 'none');
  expect((await strokes(page).getAttribute('d'))!.length).toBeGreaterThan(200);
});

test('fingers beside a working stylus are a palm; a moment later they undo', async ({ page, cdp }) => {
  await penStroke(cdp, wave(400));
  await penStroke(cdp, wave(600));
  await expect(strokes(page)).toHaveCount(2);
  await penStroke(cdp, wave(800));
  await tapWith(cdp, [[300, 900], [380, 900]]);
  await expect(page.locator('.toast', { hasText: 'Undone' })).toHaveCount(0);
  await expect(strokes(page)).toHaveCount(3);
  // The stylus counts as at work for 600 ms after it lifts.
  await page.waitForTimeout(700);
  await tapWith(cdp, [[300, 900], [380, 900]]);
  await expect(strokes(page)).toHaveCount(2);
  await expect(page.locator('.palette')).toBeVisible();
});

test('pressing on a stroke with the pen picks it up to move it', async ({ page, cdp }) => {
  await take(page, 'p');
  await penStroke(cdp, WAVY);
  await expect(strokes(page)).toHaveCount(1);
  const before = await attributes(strokes(page), 'd');
  await pen(cdp, 'down', ON_IT);
  await expect(selection(page)).toHaveCount(1);
  for (let i = 1; i <= 10; i++) await pen(cdp, 'move', [ON_IT[0] + i * 5, ON_IT[1] + i * 10]);
  await pen(cdp, 'up', [ON_IT[0] + 50, ON_IT[1] + 100]);
  await expect(selection(page)).toHaveCount(0);
  await expect(strokes(page)).toHaveCount(1);
  expect(await attributes(strokes(page), 'd')).not.toEqual(before);
  await expect(inHand(page, 'Pen')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => attributes(strokes(page), 'd')).toEqual(before);
});

test('holding the pen on empty paper leaves a dot', async ({ page, cdp }) => {
  await take(page, 'p');
  await pen(cdp, 'down', [600, 700]);
  await page.waitForTimeout(650);
  await expect(selection(page)).toHaveCount(0);
  await pen(cdp, 'up', [600, 700]);
  await expect(strokes(page)).toHaveCount(1);
});

test('a stroke started on top of another one draws', async ({ page, cdp }) => {
  await take(page, 'p');
  await penStroke(cdp, WAVY);
  await penStroke(cdp, [ON_IT, ...Array.from({ length: 20 }, (_, i): Point => [ON_IT[0] + (i + 1) * 6, 320 + i * 4])]);
  await expect(strokes(page)).toHaveCount(2);
  await expect(selection(page)).toHaveCount(0);
});

test('what the tool will do shows under the stylus before it touches', async ({ page, cdp }) => {
  await take(page, 'p');
  await pen(cdp, 'hover', [500, 250]);
  await pen(cdp, 'hover', [520, 260]);
  const dot = page.locator('.hover-mark circle');
  await expect.poll(async () => {
    const box = await dot.boundingBox();
    return box && Math.hypot(box.x + box.width / 2 - 520, box.y + box.height / 2 - 260);
  }).toBeLessThan(2);
  // As faint as the line would be.
  await page.locator('.palette').getByRole('button', { name: 'Pen' }).click();
  await page.getByRole('slider', { name: 'Pen opacity' }).fill('0.4');
  await page.keyboard.press('Escape');
  await expect(page.locator('.size-picker')).toHaveCount(0);
  await pen(cdp, 'hover', [522, 262]);
  await expect(dot).toHaveAttribute('opacity', '0.4');
  await take(page, 's');
  await pen(cdp, 'hover', [540, 260]);
  await expect(page.locator('.hover-mark > g > *')).toHaveCount(1);
  await take(page, 'e');
  await pen(cdp, 'hover', [545, 265]);
  await expect(page.locator('.hover-mark .eraser-reach')).toHaveCount(1);
});

test('a line is ruled with the pen in hand too', async ({ page, cdp }) => {
  await take(page, 'p');
  await penHeld(cdp, line([150, 900], [450, 900]), () => expect(strokes(page)).toHaveAttribute('d', RULED));
  await expect(strokes(page)).toHaveCount(1);
  await expect(strokes(page)).toHaveAttribute('d', RULED);
});
