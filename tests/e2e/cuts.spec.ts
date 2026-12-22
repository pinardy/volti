import type { Page } from '@playwright/test';
import { chooseSetting, drag, expect, LANDSCAPE, openScore, showBars, stopAnnotating, take, test, toast, toggleSetting, turn } from './helpers';

/** The grey wash over a passage, or a whole page, that is not played. */
const wash = (page: Page) => page.locator('.stage .ink-main rect[opacity="0.76"]');

/** Cut pages 2 and 3 with the button, and go back to page 1. */
async function cutTwoAndThree(page: Page) {
  await take(page, 'c');
  for (const n of [2, 3]) {
    await turn(page, 'ArrowRight', String(n));
    await page.getByRole('button', { name: `Cut all of page ${n}` }).click();
    await expect(page.getByRole('button', { name: `Play page ${n} again` })).toBeVisible();
  }
  await stopAnnotating(page);
  await turn(page, 'Home', '1');
}

test.describe('one page at a time', () => {
  test.beforeEach(({ page }) => openScore(page));

  test('a box greys out a passage, and can be undone and redone', async ({ page }) => {
    await take(page, 'c');
    await drag(page, [80, 200], [700, 420]);
    await expect(wash(page)).toHaveCount(1);
    await page.keyboard.press('Control+z');
    await expect(wash(page)).toHaveCount(0);
    await page.keyboard.press('Control+Shift+z');
    await expect(wash(page)).toHaveCount(1);
  });

  test('a box over the whole page cuts the page', async ({ page }) => {
    await turn(page, 'ArrowRight', '2');
    await take(page, 'c');
    await drag(page, [40, 30], [780, 1130]);
    await expect(toast(page)).toContainText('Page 2 is cut');
    await expect(wash(page)).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Play page 2 again' })).toBeVisible();
  });

  test('the button cuts a page without a message', async ({ page }) => {
    await take(page, 'c');
    await page.getByRole('button', { name: 'Cut all of page 1' }).click();
    await expect(wash(page)).toHaveCount(1);
    await expect(toast(page)).toBeEmpty();
  });

  test('turning passes over pages that are cut, both ways', async ({ page }) => {
    await cutTwoAndThree(page);
    await turn(page, 'ArrowRight', '4');
    await turn(page, 'ArrowLeft', '1');
  });

  test('half-page turns pass over them too', async ({ page }) => {
    await cutTwoAndThree(page);
    await toggleSetting(page, 'Half-page turns');
    await turn(page, 'ArrowRight', '1,4');
    await turn(page, 'ArrowRight', '4');
    await turn(page, 'ArrowLeft', '1,4');
    await turn(page, 'ArrowLeft', '1');
  });

  test('the page overview tells which pages are cut', async ({ page }) => {
    await cutTwoAndThree(page);
    await showBars(page);
    await page.locator('.page-count').click();
    await expect(page.locator('.overview .thumb.is-dim .thumb-label')).toHaveText(['2Cut', '3Cut']);
  });

  test('in the scrolling layout a strip stands for each cut page, and can bring it back', async ({ page }) => {
    await cutTwoAndThree(page);
    await chooseSetting(page, 'Layout', 'Scroll');
    await page.mouse.move(400, 500);
    await page.mouse.wheel(0, 700);
    await expect(page.locator('.cut-strip')).toHaveCount(2);
    await page.locator('.cut-strip button').first().click();
    await expect(page.locator('.cut-strip')).toHaveCount(1);
  });
});

test.describe('with two pages on screen', () => {
  test.use({ viewport: LANDSCAPE });
  test('each page has its own button, and a pair is skipped only when both are cut', async ({ page }) => {
    await openScore(page);
    await turn(page, 'ArrowRight', '3,4');
    await take(page, 'c');
    await expect(page.locator('.tray .chip')).toHaveText(['Cut all of page 3', 'Cut all of page 4']);
    await page.getByRole('button', { name: 'Cut all of page 3' }).click();
    await expect(wash(page)).toHaveCount(1);
    await stopAnnotating(page);
    await turn(page, 'ArrowLeft', '1,2');
    await turn(page, 'ArrowRight', '3,4');
    await take(page, 'c');
    await page.getByRole('button', { name: 'Cut all of page 4' }).click();
    await expect(wash(page)).toHaveCount(2);
    await stopAnnotating(page);
    await turn(page, 'ArrowLeft', '1,2');
    await turn(page, 'ArrowRight', '5,6');
  });
});
