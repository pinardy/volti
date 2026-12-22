import { expect, menuItem, openScore, PHONE, test } from './helpers';

test.use({ viewport: PHONE });
test.beforeEach(({ page }) => openScore(page));

test('going to a bar or letter is in the menu, as the bars have no room for it', async ({ page }) => {
  await expect(page.locator('.bottombar').getByRole('button', { name: 'Go to a bar or letter' })).toBeHidden();
  await menuItem(page, 'Go to a bar or letter');
  await expect(page.getByRole('complementary', { name: 'Go to a bar or letter' })).toBeVisible();
});

test('every button in the bars fits on the screen', async ({ page }) => {
  const cramped = await page.locator('.topbar .actions button, .bottombar button').evaluateAll((buttons) =>
    buttons
      .map((b) => ({ name: b.getAttribute('aria-label'), box: b.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && (box.left < -1 || box.right > innerWidth + 1 || box.width < 24))
      .map(({ name }) => name),
  );
  expect(cramped).toEqual([]);
  // The tabs and the page slider still have some room left between them.
  for (const part of ['.tabs', '.page-scrub']) expect((await page.locator(part).boundingBox())!.width).toBeGreaterThan(60);
});
