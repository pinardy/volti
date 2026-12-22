import type { CDPSession, Page } from '@playwright/test';
import { circle, expect, highlights, line, numbers, openScore, pen, penHeld, penStroke, RULED, strokes, take, test, type Point } from './helpers';

test.beforeEach(({ page }) => openScore(page));

/** Held long enough to be tidied up (600 ms), for a stroke that should not be. */
const HOLD = 800;
/** Mouse strokes, held at the end until `then` is through. */
async function draw(page: Page, points: Point[], then?: () => Promise<unknown>) {
  await page.mouse.move(...points[0]);
  await page.mouse.down();
  for (const p of points.slice(1)) await page.mouse.move(...p);
  await then?.();
  await page.mouse.up();
}
const penMoves = async (cdp: CDPSession, points: Point[]) => {
  for (const p of points) await pen(cdp, 'move', p);
};
/** The path is made of straight segments only, through this many points. */
const straightThrough = async (page: Page, points: number) => {
  const d = (await strokes(page).last().getAttribute('d'))!;
  return !/[QC]/i.test(d) && numbers(d).length === points * 2;
};
const width = async (page: Page, n: number) => {
  const xs = numbers((await strokes(page).nth(n).getAttribute('d'))!).filter((_, i) => i % 2 === 0);
  return Math.max(...xs) - Math.min(...xs);
};

test('a nearly level line that is held is ruled level, and its end follows until it is let go', async ({ page }) => {
  await take(page, 'p');
  await draw(page, line([200, 300], [500, 306]), async () => {
    await expect(strokes(page)).toHaveAttribute('d', RULED);
    const held = await strokes(page).getAttribute('d');
    await page.mouse.move(520, 380);
    await expect(strokes(page)).not.toHaveAttribute('d', held!);
    await expect(strokes(page)).toHaveAttribute('d', RULED);
    await page.mouse.move(500, 303);
  });
  await expect(strokes(page)).toHaveCount(1);
  await expect.poll(async () => {
    const [, y0, , y1] = numbers((await strokes(page).getAttribute('d'))!);
    return y1 - y0;
  }).toBe(0);
  await expect(strokes(page)).toHaveAttribute('d', RULED);
});

test('a line that is not held stays as drawn', async ({ page }) => {
  await take(page, 'p');
  await draw(page, line([200, 400], [500, 406]));
  await expect(strokes(page)).toHaveCount(1);
  expect(numbers((await strokes(page).getAttribute('d'))!).length).toBeGreaterThan(8);
});

test('a slur held at its end stays a slur', async ({ page, cdp }) => {
  await take(page, 'p');
  await penHeld(cdp, Array.from({ length: 41 }, (_, i): Point => [450 + i * 6, 900 - 45 * Math.sin((i / 40) * Math.PI)]), () => page.waitForTimeout(HOLD));
  await expect(strokes(page)).toHaveCount(1);
  await expect(strokes(page)).toHaveAttribute('d', /Q/);
  expect(numbers((await strokes(page).getAttribute('d'))!).length).toBeGreaterThan(8);
});

test('a short dash stays as drawn, even when held', async ({ page }) => {
  await take(page, 'p');
  await draw(page, line([300, 600], [314, 600], 6, 0), () => page.waitForTimeout(HOLD));
  await expect(strokes(page)).toHaveCount(1);
  expect(numbers((await strokes(page).getAttribute('d'))!).length).toBeGreaterThan(4);
});

test('the highlighter rules a held line too, and keeps its slope', async ({ page }) => {
  await take(page, 'h');
  await draw(page, line([200, 700], [420, 780]), () => expect(highlights(page)).toHaveAttribute('d', RULED));
  await expect(highlights(page)).toHaveCount(1);
  await expect(highlights(page)).toHaveAttribute('d', RULED);
  const [x0, y0, x1, y1] = numbers((await highlights(page).getAttribute('d'))!);
  expect((y1 - y0) / (x1 - x0)).toBeCloseTo(80 / 220, 1);
});

test('a circle that is held becomes a clean one; without holding it stays as drawn', async ({ page, cdp }) => {
  await take(page, 'p');
  await penHeld(cdp, circle(300, 350, 80, 60), () => expect.poll(() => straightThrough(page, 49)).toBe(true));
  await expect(strokes(page)).toHaveCount(1);
  expect(await straightThrough(page, 49)).toBe(true);
  await expect(strokes(page)).toHaveAttribute('fill', 'none');
  await penStroke(cdp, circle(600, 350, 80, 60));
  await expect(strokes(page)).toHaveCount(2);
  await expect(strokes(page).last()).toHaveAttribute('d', /[QC]/);
});

test('a box that is held becomes a clean one, and is one step to undo', async ({ page, cdp }) => {
  await take(page, 'p');
  const box = [...line([150, 550], [350, 552]), ...line([350, 552], [348, 650], 20), ...line([348, 650], [152, 648]), ...line([152, 648], [150, 552], 20)];
  await penHeld(cdp, box, () => expect.poll(() => straightThrough(page, 5)).toBe(true));
  await expect(strokes(page)).toHaveCount(1);
  expect(await straightThrough(page, 5)).toBe(true);
  await page.keyboard.press('Control+z');
  await expect(strokes(page)).toHaveCount(0);
});

test('an arrow that is held becomes a clean one, and its tip follows the pen', async ({ page, cdp }) => {
  await take(page, 'p');
  const arrow = [...line([450, 600], [650, 560]), ...line([650, 560], [612, 545], 8), ...line([612, 545], [650, 560], 8), ...line([650, 560], [620, 590], 8)];
  await penHeld(cdp, arrow, async () => {
    // Shaft, tip, barb, tip, barb.
    await expect.poll(() => straightThrough(page, 5)).toBe(true);
    const held = await strokes(page).getAttribute('d');
    await penMoves(cdp, line([620, 590], [640, 650], 10));
    await expect(strokes(page)).not.toHaveAttribute('d', held!);
  }, [640, 650]);
  await expect(strokes(page)).toHaveCount(1);
  expect(await straightThrough(page, 5)).toBe(true);
  await expect(strokes(page)).toHaveAttribute('fill', 'none');
});

test('dragging on from a circle that has just become clean makes it bigger', async ({ page, cdp }) => {
  await take(page, 'p');
  await penHeld(cdp, circle(300, 350, 80, 60), () => expect.poll(() => straightThrough(page, 49)).toBe(true));
  await expect(strokes(page)).toHaveCount(1);
  // From 50 to 100 pixels away from its middle: twice as big.
  await penHeld(cdp, circle(300, 850, 50, 50), async () => {
    await expect(strokes(page)).toHaveCount(2);
    await expect.poll(() => straightThrough(page, 49)).toBe(true);
    await penMoves(cdp, line([350, 856], [400, 856], 10));
  }, [400, 856]);
  await expect.poll(async () => Math.abs((await width(page, 1)) / (await width(page, 0)) - 100 / 80)).toBeLessThan(0.12);
});
