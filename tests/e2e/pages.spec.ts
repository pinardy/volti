import { drawn, expect, onPage, openScore, pressAndHold, showBars, stopAnnotating, storedScore, take, test, turn } from './helpers';
import type { Page } from '@playwright/test';

async function editPages(page: Page) {
  await showBars(page);
  await page.locator('.page-count').click();
  await page.getByRole('button', { name: 'Edit pages' }).click();
  await page.locator('.overview .thumb').first().click();
  await expect(page.locator('.page-tools')).toContainText('1 selected');
}
async function savePages(page: Page) {
  await page.getByRole('button', { name: 'Save pages' }).click();
  await expect(page.locator('.page-tools')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.overview')).toHaveCount(0);
}

test.beforeEach(({ page }) => openScore(page));

test('a page that is rotated is drawn on its side, and the others stay upright', async ({ page }) => {
  const upright = await drawn(page, 1);
  expect(upright.height).toBeGreaterThan(upright.width);
  await editPages(page);
  await page.locator('.page-tools').getByRole('button', { name: 'Rotate' }).click();
  await savePages(page);
  await onPage(page, '1');
  const sideways = await drawn(page, 1);
  expect(sideways.width).toBeGreaterThan(sideways.height);
  await turn(page, 'ArrowRight', '2');
  const next = await drawn(page, 2);
  expect(next.height).toBeGreaterThan(next.width);
});

test('letters, flags and cuts move along with their page when one before it is deleted', async ({ page, cdp }) => {
  await turn(page, 'ArrowRight', '2');
  await turn(page, 'ArrowRight', '3');
  await take(page, 'm');
  await page.mouse.click(200, 300);
  await expect(page.locator('.place-namer input')).toBeFocused();
  await page.keyboard.type('c');
  await page.keyboard.press('Enter');
  await take(page, 'c');
  await page.getByRole('button', { name: 'Cut all of page 3' }).click();
  await stopAnnotating(page);
  await pressAndHold(page, cdp, [500, 700]);
  await expect(page.locator('.stage .flag')).toHaveCount(1);
  const where = async () => {
    const { pageCount, places, flags, cutPages } = await storedScore(page);
    return { pageCount, letter: places?.map((p) => p.page), flag: flags?.map((f) => f.page), cutPages };
  };
  await expect.poll(where).toEqual({ pageCount: 24, letter: [3], flag: [3], cutPages: [3] });
  await editPages(page);
  await page.locator('.page-tools').getByRole('button', { name: 'Delete' }).click();
  await savePages(page);
  await expect.poll(where).toEqual({ pageCount: 23, letter: [2], flag: [2], cutPages: [2] });
});
