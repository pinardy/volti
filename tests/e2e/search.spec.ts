import type { Page } from '@playwright/test';
import { chooseSetting, expect, LANDSCAPE, menuItem, onPage, openScore, scan, stopAnnotating, take, test } from './helpers';

const status = (page: Page) => page.locator('.drawer [role=status]');
const results = (page: Page) => page.locator('.drawer .row');

async function find(page: Page, words: string) {
  await page.keyboard.press('Control+f');
  const field = page.getByRole('searchbox', { name: 'Find in this score' });
  await expect(field).toBeFocused();
  await field.fill(words);
}
/** Follow the first result, and see that the words it points out are in plain view. */
async function follow(page: Page) {
  await results(page).first().getByRole('button').click();
  const found = page.locator('.found');
  await expect(found).toBeInViewport();
  await expect.poll(() => found.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 20 && document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2)[0]?.closest('.sheet') === el.closest('.sheet');
  })).toBe(true);
  return found;
}

test('printed words are found whatever their case, and shown on their page', async ({ page }) => {
  await openScore(page);
  await find(page, 'SUITE no. 5');
  await expect(status(page)).toHaveText('1 match');
  await expect(results(page)).toContainText('Page 5');
  await follow(page);
  await onPage(page, '5');
});

test('a note is found by its words, without their accents', async ({ page }) => {
  await openScore(page);
  await take(page, 'n');
  await page.mouse.click(600, 200);
  await expect(page.locator('.note-card textarea')).toBeFocused();
  await page.keyboard.type('Changed Überraschung');
  await page.keyboard.press('Escape');
  await stopAnnotating(page);
  await find(page, 'uberra');
  await expect(status(page)).toHaveText('1 match');
  await expect(results(page)).toContainText('your note');
});

test('it says so when the words are not there', async ({ page }) => {
  await openScore(page);
  await find(page, 'zzzqq');
  await expect(status(page)).toHaveText('“zzzqq” is not in this score.');
});

test('it says why nothing is found in a scan', async ({ page }) => {
  await openScore(page, await scan());
  await find(page, 'allegro');
  await expect(status(page)).toContainText('This score is a scan');
});

test('in the scrolling layout a result scrolls into view', async ({ page }) => {
  await openScore(page);
  await chooseSetting(page, 'Layout', 'Scroll');
  await find(page, 'suite no. 9');
  await expect(status(page)).toHaveText('1 match');
  const found = await follow(page);
  await expect(page.locator('.sheet[data-page="9"] .found')).toHaveCount(1);
  expect((await found.boundingBox())!.y).toBeLessThan(1180 * 0.8);
});

test.describe('with two pages on screen', () => {
  test.use({ viewport: LANDSCAPE });
  test('a result shows on the right-hand page, also with cropped margins', async ({ page }) => {
    await openScore(page);
    await menuItem(page, 'Crop margins');
    await page.getByRole('button', { name: 'Detect margins' }).click();
    await expect(page.getByRole('button', { name: 'Detect margins' })).toBeEnabled();
    await page.keyboard.press('Escape');
    await find(page, 'suite no. 6');
    await expect(status(page)).toHaveText('1 match');
    await follow(page);
    await onPage(page, '5,6');
    await expect(page.locator('.sheet[data-page="6"] .found')).toHaveCount(1);
  });
});
