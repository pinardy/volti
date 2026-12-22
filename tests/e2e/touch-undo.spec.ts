import type { Page } from '@playwright/test';
import { chooseSetting, drag, expect, openScore, strokes, take, tapWith, test, touch, type Point } from './helpers';

const ONE: Point[] = [[300, 900]];
const TWO: Point[] = [[300, 900], [380, 900]];
const THREE: Point[] = [[300, 900], [380, 900], [460, 900]];

async function threeLines(page: Page) {
  await take(page, 'p');
  for (const y of [300, 400, 500]) await drag(page, [200, y], [500, y + 40]);
  await expect(strokes(page)).toHaveCount(3);
}
const undone = (page: Page) => page.locator('.toast', { hasText: 'Undone' });

test('a tap with two fingers undoes, with three redoes, with one does neither', async ({ page, cdp }) => {
  await openScore(page);
  await threeLines(page);
  await tapWith(cdp, ONE);
  await expect(page.locator('.palette')).toBeVisible();
  await expect(strokes(page)).toHaveCount(3);
  await tapWith(cdp, TWO);
  await expect(strokes(page)).toHaveCount(2);
  await expect(undone(page)).toBeVisible();
  await tapWith(cdp, TWO);
  await expect(strokes(page)).toHaveCount(1);
  await tapWith(cdp, THREE);
  await expect(strokes(page)).toHaveCount(2);
  await expect(page.locator('.viewer.is-moving')).toHaveCount(0);
});

test('fingers that rest, zoom, or are as wide as a palm do not undo', async ({ page, cdp }) => {
  await openScore(page);
  await threeLines(page);
  // Resting.
  await touch(cdp, 'touchStart', ONE);
  await touch(cdp, 'touchStart', TWO);
  await page.waitForTimeout(600);
  await touch(cdp, 'touchEnd', []);
  // A palm.
  const wide = (points: Point[]) => points.map(([x, y], id) => ({ x, y, id, radiusX: 60, radiusY: 60 }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: wide([[300, 900]]) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: wide([[300, 900], [420, 900]]) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  // Zooming.
  await touch(cdp, 'touchStart', ONE);
  await touch(cdp, 'touchStart', TWO);
  for (let i = 1; i <= 5; i++) await touch(cdp, 'touchMove', [[300 - i * 8, 900], [380 + i * 8, 900]]);
  await touch(cdp, 'touchEnd', []);
  await expect(page.locator('.viewer.is-moving')).toHaveCount(0);
  await expect(undone(page)).toHaveCount(0);
  await expect(strokes(page)).toHaveCount(3);
  // The page is zoomed, but nothing else is in the way of a real tap.
  await tapWith(cdp, TWO);
  await expect(strokes(page)).toHaveCount(2);
});

test('in the scrolling layout two fingers undo without scrolling, and scrolling does not undo', async ({ page, cdp }) => {
  await openScore(page);
  await chooseSetting(page, 'Layout', 'Scroll');
  await threeLines(page);
  const top = () => page.locator('.scroller').evaluate((el) => el.scrollTop);
  const before = await top();
  await tapWith(cdp, TWO);
  await expect(strokes(page)).toHaveCount(2);
  expect(await top()).toBe(before);
  await touch(cdp, 'touchStart', [[300, 800]]);
  for (let i = 1; i <= 8; i++) await touch(cdp, 'touchMove', [[300, 800 - i * 20]]);
  await touch(cdp, 'touchEnd', []);
  await expect.poll(top).toBeGreaterThan(before);
  await expect(strokes(page)).toHaveCount(2);
});
