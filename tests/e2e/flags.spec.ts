import type { Page } from '@playwright/test';
import { expect, LANDSCAPE, onPage, openScore, pressAndHold, showBars, storedScore, test, toast, touch, turn } from './helpers';

const flags = (page: Page) => page.locator('.stage .flag');
const list = (page: Page) => page.getByRole('complementary', { name: 'To practise' });
const openList = async (page: Page) => {
  await showBars(page);
  await page.getByRole('button', { name: 'To practise' }).click();
  await expect(list(page)).toBeVisible();
};

test('holding a finger on the page flags that spot, does nothing else, and can be undone', async ({ page, cdp }) => {
  await openScore(page);
  await pressAndHold(page, cdp, [300, 500]);
  await expect(flags(page)).toHaveCount(1);
  await expect(toast(page)).toContainText('Flagged');
  const pole = (await page.locator('.flag-pole').boundingBox())!;
  expect(Math.hypot(pole.x + pole.width / 2 - 300, pole.y + pole.height - 500)).toBeLessThan(4);
  await onPage(page, '1');
  await expect(page.locator('.app.bars-off')).toHaveCount(0);
  await toast(page).getByRole('button').click();
  await expect(flags(page)).toHaveCount(0);
});

test('a thumb at the edge or a slow swipe does not flag', async ({ page, cdp }) => {
  await openScore(page);
  await pressAndHold(page, cdp, [10, 600]);
  await touch(cdp, 'touchStart', [[400, 600]]);
  // Slower than a press takes to flag (600 ms).
  for (let i = 1; i < 12; i++) {
    await touch(cdp, 'touchMove', [[400 - i * 20, 600]]);
    await page.waitForTimeout(70);
  }
  await touch(cdp, 'touchEnd', []);
  await expect(flags(page)).toHaveCount(0);
  // This one does, so the others had their chance.
  await turn(page, 'Home', '1');
  await pressAndHold(page, cdp, [300, 500]);
  await expect(flags(page)).toHaveCount(1);
  await expect.poll(async () => (await storedScore(page)).flags?.length).toBe(1);
});

test('a flag takes a comment, is listed to practise, and goes once it is ticked off', async ({ page, cdp }) => {
  await openScore(page);
  await pressAndHold(page, cdp, [300, 500]);
  await pressAndHold(page, cdp, [500, 800]);
  await expect(flags(page)).toHaveCount(2);
  await page.touchscreen.tap(304, 490);
  const card = page.getByRole('dialog', { name: 'Flag' });
  await card.getByRole('textbox').tap();
  await page.keyboard.type('shift to 4th');
  await card.getByRole('button', { name: 'Done' }).tap();
  await expect(card).toHaveCount(0);
  await openList(page);
  await expect(list(page).locator('.row-title')).toHaveText(['shift to 4th', 'Page 1']);
  await list(page).getByRole('checkbox', { name: 'shift to 4th: fixed' }).click();
  await expect(list(page)).toContainText('Fixed (1)');
  await expect(flags(page)).toHaveCount(1);
});

test('the list of flags goes to the page', async ({ page, cdp }) => {
  await openScore(page);
  await pressAndHold(page, cdp, [300, 500]);
  await expect(flags(page)).toHaveCount(1);
  await turn(page, 'End', '24');
  await openList(page);
  await list(page).locator('.row-main').click();
  await onPage(page, '1');
});

test.describe('with two pages on screen', () => {
  test.use({ viewport: LANDSCAPE });
  test('locked for a performance, flags are out of sight and none can be made', async ({ page, cdp }) => {
    await openScore(page);
    await pressAndHold(page, cdp, [590, 400]);
    await expect(flags(page)).toHaveCount(1);
    await showBars(page);
    await page.getByRole('button', { name: /Performance lock/ }).hover();
    await page.mouse.down();
    await expect(page.locator('.app.is-locked')).toHaveCount(1);
    await page.mouse.up();
    await expect(flags(page)).toHaveCount(0);
    await pressAndHold(page, cdp, [400, 300]);
    await expect(flags(page)).toHaveCount(0);
    expect((await storedScore(page)).flags).toHaveLength(1);
  });
});
