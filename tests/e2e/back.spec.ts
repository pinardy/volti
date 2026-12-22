import type { Page } from '@playwright/test';
import { drag, expect, onPage, openScore, pen, pressAndHold, storedItems, strokes, take, test } from './helpers';

const palette = (page: Page) => page.locator('.palette');
const annotate = (page: Page) => page.getByRole('button', { name: 'Annotate' });
/** How many of the app's own entries are behind the one history is on. */
const depth = (page: Page) => page.evaluate(() => (history.state as { volti?: number } | null)?.volti ?? 0);
/** The Back button, which leaves the app when nothing of its own is left to go back from. */
const back = (page: Page) => page.evaluate(() => history.back());

test('Back puts the tools away and keeps what was drawn, and Done leaves nothing to go back from', async ({ page }) => {
  await openScore(page);
  expect(await depth(page)).toBe(0);
  await annotate(page).click();
  await drag(page, [300, 500], [420, 560]);
  await expect.poll(() => depth(page)).toBe(1);
  await back(page);
  await expect(palette(page)).toHaveCount(0);
  await expect(strokes(page)).toHaveCount(1);
  await onPage(page, '1');
  expect(await depth(page)).toBe(0);

  // Leaving with the button takes the entry away again, so the next Back leaves the app as before.
  await annotate(page).click();
  await expect.poll(() => depth(page)).toBe(1);
  await page.getByRole('button', { name: 'Done annotating' }).click();
  await expect(palette(page)).toHaveCount(0);
  await expect.poll(() => depth(page)).toBe(0);
  expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(3);
});

test('Back closes the last thing opened first: a card of the palette, then the tools', async ({ page }) => {
  await openScore(page);
  await annotate(page).click();
  await page.getByRole('button', { name: 'More tools and palette options' }).click();
  await expect(page.locator('.tool-tile').first()).toBeVisible();
  await expect.poll(() => depth(page)).toBe(2);
  await back(page);
  await expect(page.locator('.tool-tile')).toHaveCount(0);
  await expect(palette(page)).toBeVisible();
  await back(page);
  await expect(palette(page)).toHaveCount(0);
  await expect.poll(() => depth(page)).toBe(0);
});

test('Back closes a panel, the menu and the magnifying glass', async ({ page }) => {
  await openScore(page);
  await page.keyboard.press('?');
  const tips = page.getByRole('complementary', { name: 'Tips' });
  await expect(tips).toBeVisible();
  await back(page);
  await expect(tips).toHaveCount(0);

  await page.getByRole('button', { name: 'View options and export' }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await back(page);
  await expect(page.getByRole('menu')).toHaveCount(0);

  // A panel opened from the menu takes the menu's place: one Back closes it.
  await page.getByRole('button', { name: 'View options and export' }).click();
  await page.getByRole('menuitem', { name: 'Find in this score' }).click();
  const find = page.getByRole('searchbox');
  await expect(find).toBeVisible();
  await expect.poll(() => depth(page)).toBe(1);
  await back(page);
  await expect(find).toHaveCount(0);
  await expect.poll(() => depth(page)).toBe(0);

  // The magnifying glass too.
  await page.getByRole('button', { name: 'View options and export' }).click();
  await page.getByRole('menuitem', { name: 'Magnifying glass' }).click();
  await expect(page.locator('.loupe')).toBeVisible();
  await back(page);
  await expect(page.locator('.loupe')).toHaveCount(0);
});

test('Back keeps the words of a note that is being written', async ({ page, cdp }) => {
  await openScore(page);
  await pressAndHold(page, cdp, [300, 500]);
  await page.touchscreen.tap(304, 490);
  const card = page.getByRole('dialog', { name: 'Flag' });
  await card.getByRole('textbox').tap();
  await page.keyboard.type('rush less');
  await back(page);
  await expect(card).toHaveCount(0);
  await page.touchscreen.tap(304, 490);
  await expect(card.getByRole('textbox')).toHaveValue('rush less');
});

test('Back keeps text that is being typed on the page', async ({ page }) => {
  await openScore(page);
  await take(page, 't');
  await page.mouse.click(200, 1000);
  await page.keyboard.type('poco rit.');
  await back(page);
  await expect(palette(page)).toHaveCount(0);
  await expect(page.locator('.stage .ink-main text')).toHaveText('poco rit.');
  await expect.poll(() => storedItems(page, 1)).toMatchObject([{ type: 'text', text: 'poco rit.' }]);
});

test('an entry left from before a reload is taken away, so Back is not pressed for nothing', async ({ page }) => {
  await openScore(page);
  await annotate(page).click();
  await expect.poll(() => depth(page)).toBe(1);
  await page.reload();
  await expect(page.locator('.stage .sheet').first()).toBeVisible();
  await expect.poll(() => depth(page)).toBe(0);
  await expect(palette(page)).toHaveCount(0);
});

test('after Back, a stylus that starts writing gets its entry when the stroke ends, not before', async ({ page, cdp }) => {
  await openScore(page);
  await annotate(page).click();
  await expect.poll(() => depth(page)).toBe(1);
  await back(page);
  await expect(palette(page)).toHaveCount(0);
  // Chrome's Back skips an entry made before a touch that counts, and a pen going down does not count yet.
  await pen(cdp, 'down', [300, 500]);
  await pen(cdp, 'move', [360, 520]);
  await expect(palette(page)).toBeVisible();
  expect(await depth(page)).toBe(0);
  await pen(cdp, 'up', [360, 520]);
  await expect.poll(() => depth(page)).toBe(1);
  await back(page);
  await expect(palette(page)).toHaveCount(0);
  await expect(strokes(page)).toHaveCount(1);
});
