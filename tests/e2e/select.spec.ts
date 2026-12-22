import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { attributes, drag, expect, fixture, highlights, openScore, stored, strokes, take, test } from './helpers';

const RED = '#c8362b';
const BLUE = '#2456c9';
const BLACK = '#1f2023';
const YELLOW = '#ffd60a';
const swatch = (page: Page, n: number) => page.locator('.palette-colours .swatch').nth(n);

/** Two pen lines and a highlighter one, with the select tool in hand. */
test.beforeEach(async ({ page }) => {
  await openScore(page);
  await take(page, 'p');
  await drag(page, [200, 300], [500, 300]);
  await drag(page, [200, 400], [500, 420]);
  await take(page, 'h');
  await drag(page, [200, 700], [420, 705]);
  await expect(strokes(page)).toHaveCount(2);
  await expect(highlights(page)).toHaveCount(1);
  await take(page, 'v');
});

test('colours are for what is selected, and dimmed when nothing is', async ({ page }) => {
  await expect(swatch(page, 0)).toBeDisabled();
  await page.mouse.click(350, 300);
  await expect(page.locator('.sel-box')).toHaveCount(1);
  await expect(swatch(page, 0)).toBeEnabled();
});

test('a tapped line can be recoloured on its own, and undone', async ({ page }) => {
  await page.mouse.click(350, 300);
  await swatch(page, 1).click();
  await expect.poll(() => attributes(strokes(page), 'stroke')).toEqual([RED, BLACK]);
  await expect(page.locator('.sel-box')).toHaveCount(1);
  await swatch(page, 0).click();
  await expect.poll(() => attributes(strokes(page), 'stroke')).toEqual([BLACK, BLACK]);
  await page.keyboard.press('Control+z');
  await expect.poll(() => attributes(strokes(page), 'stroke')).toEqual([RED, BLACK]);
});

test('recolouring everything leaves highlighting its own colour', async ({ page }) => {
  await page.mouse.move(60, 180);
  await page.mouse.down();
  for (const [x, y] of [[640, 180], [640, 820], [60, 820], [60, 180]]) await page.mouse.move(x, y, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator('.sel-box')).toHaveCount(1);
  await swatch(page, 2).click();
  await expect.poll(() => attributes(strokes(page), 'stroke')).toEqual([BLUE, BLUE]);
  expect(await attributes(highlights(page), 'stroke')).toEqual([YELLOW]);
});

test('a new score lets go of what was selected in the last one, so Delete cannot reach it out of sight', async ({ page }) => {
  await page.mouse.click(350, 300);
  await expect(page.locator('.sel-box')).toHaveCount(1);
  const pdf = readFileSync(fixture('owner-only')).toString('base64');
  await page.evaluate((base64) => {
    const files = new DataTransfer();
    files.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'dropped.pdf', { type: 'application/pdf' }));
    document.querySelector('.app')!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: files }));
  }, pdf);
  await expect(page.locator('.tab.is-active')).toHaveText('dropped');
  await page.keyboard.press('Delete');
  // Long enough for a deletion to be stored.
  await page.waitForTimeout(400);
  expect((await stored(page)).annotations.map((a) => a.items.length)).toEqual([3]);
});
