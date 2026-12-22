import { drag, expect, openScore, pagesShown, ready, stored, test } from './helpers';

test('add a score, turn a page, draw, and find it all after a reload', async ({ page }) => {
  await openScore(page);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => pagesShown(page)).toBe('2');
  await page.keyboard.press('p');
  await drag(page, [200, 400], [400, 420]);
  await expect.poll(async () => (await stored(page)).annotations.map((a) => [a.page, a.items.length])).toEqual([[2, 1]]);
  await page.reload();
  await ready(page);
  expect(await pagesShown(page)).toBe('2');
  await expect(page.locator('.stage .ink-main path')).toHaveCount(1);
});
