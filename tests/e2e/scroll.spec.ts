import type { Page } from '@playwright/test';
import { chooseSetting, expect, openScore, test } from './helpers';

test.use({ strictConsole: true });
test.beforeEach(async ({ page }) => {
  await openScore(page);
  await chooseSetting(page, 'Layout', 'Scroll');
  await expect(page.locator('.scroller .sheet[data-state="ready"]').first()).toBeVisible();
});

/** The pages in view, each with whether it is drawn. */
const inView = (page: Page) =>
  page.locator('.scroller').evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [...el.querySelectorAll<HTMLElement>('.scroll-leaf')]
      .filter((leaf) => {
        const r = leaf.getBoundingClientRect();
        return r.bottom > box.top && r.top < box.bottom;
      })
      .map((leaf) => leaf.querySelector<HTMLElement>('.sheet')?.dataset.state === 'ready' && !!leaf.querySelector('canvas')?.width);
  });

/** Scroll smoothly, as a finger would. */
const scrollTo = (page: Page, top: number) =>
  page.locator('.scroller').evaluate(
    (el, top) =>
      new Promise<void>((done) => {
        const from = el.scrollTop;
        let i = 0;
        const step = () => {
          i++;
          el.scrollTop = from + ((top - from) * i) / 20;
          if (i < 20) requestAnimationFrame(step);
          else done();
        };
        step();
      }),
    top,
  );

test('wherever scrolling stops, the pages in view are drawn', async ({ page }) => {
  for (const top of [900, 2400, 5200, 9000, 5200, 300]) {
    await scrollTo(page, top);
    await expect.poll(async () => {
      const pages = await inView(page);
      return pages.length > 0 && pages.every(Boolean);
    }, { message: `pages drawn at ${top}` }).toBe(true);
    expect(Math.abs((await page.locator('.scroller').evaluate((el) => el.scrollTop)) - top)).toBeLessThan(2);
    // Pages far away are let go of.
    expect(await page.locator('.scroller .sheet').count()).toBeLessThan(8);
  }
});

test('the scrolling layout zooms, and draws its pages again', async ({ page }) => {
  const canvas = page.locator('.scroller .sheet[data-page="1"] canvas');
  const before = await canvas.evaluate((c: HTMLCanvasElement) => c.width);
  await page.mouse.move(400, 600);
  await page.keyboard.down('Control');
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect.poll(() => page.locator('.scroller').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(before);
  await expect.poll(async () => (await inView(page)).every(Boolean)).toBe(true);
});
