import type { Page } from '@playwright/test';
import { chooseSetting, drag, expect, LANDSCAPE, menuItem, openScore, stopAnnotating, take, test, turn } from './helpers';

/** The glass shows, drawn sharp, exactly what is beneath its middle. */
async function expectTrue(page: Page, n?: number) {
  await expect.poll(() => page.evaluate(() => {
    const glass = document.querySelector('.loupe-glass')!.getBoundingClientRect();
    const big = document.querySelector('.loupe .crop-frame')?.getBoundingClientRect();
    const canvas = document.querySelector<HTMLCanvasElement>('.loupe canvas');
    const [x, y] = [glass.x + glass.width / 2, glass.y + glass.height / 2];
    const sheet = document.elementsFromPoint(x, y).map((el) => el.closest<HTMLElement>('.stage > .viewer .sheet')).find(Boolean);
    if (!big || !canvas || !sheet) return null;
    const small = sheet.getBoundingClientRect();
    const off = Math.hypot(((x - big.x) / big.width - (x - small.x) / small.width) * small.width, ((y - big.y) / big.height - (y - small.y) / small.height) * small.height);
    return { centred: off < 0.5, sharp: canvas.width > small.width * 2, page: Number(sheet.dataset.page) };
  })).toEqual({ centred: true, sharp: true, page: n ?? expect.any(Number) });
}

test('the magnifying glass shows what is beneath it, markings too, and follows a page turn', async ({ page }) => {
  await openScore(page);
  await take(page, 'p');
  await drag(page, [200, 300], [600, 420]);
  await stopAnnotating(page);
  await menuItem(page, 'Magnifying glass');
  await expectTrue(page, 1);
  await expect(page.locator('.loupe .ink path')).toHaveCount(1);
  await drag(page, [410, 470], [400, 360]);
  await expectTrue(page, 1);
  await turn(page, 'ArrowRight', '2');
  await expectTrue(page, 2);
  await expect(page.locator('.loupe .ink path')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.loupe')).toHaveCount(0);
});

test('the glass keeps up in the scrolling layout, on night paper', async ({ page }) => {
  await openScore(page);
  await chooseSetting(page, 'Page colour', 'Night');
  await chooseSetting(page, 'Layout', 'Scroll');
  await menuItem(page, 'Magnifying glass');
  await expectTrue(page);
  await expect(page.locator('.loupe.paper-night')).toHaveCount(1);
  await page.mouse.move(400, 1000);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => page.locator('.scroller').evaluate((el) => el.scrollTop)).toBeGreaterThan(250);
  await expectTrue(page);
});

test.describe('with two pages on screen', () => {
  test.use({ viewport: LANDSCAPE });
  test('the glass can be dragged from one page to the other', async ({ page }) => {
    await openScore(page);
    await menuItem(page, 'Magnifying glass');
    await expect(page.locator('.loupe')).toBeVisible();
    await drag(page, [590, 328], [300, 300]);
    await expectTrue(page, 1);
    await drag(page, [300, 300], [850, 300]);
    await expectTrue(page, 2);
  });
});
