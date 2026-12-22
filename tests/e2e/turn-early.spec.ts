import type { Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { chooseSetting, drag, expect, exportPdf, LANDSCAPE, onPage, openScore, pagesShown, penStroke, PHONE, ready, stopAnnotating, take, test, toast, toggleSetting, turn, type Point } from './helpers';

/** A box over the last bars of the page, and a shorter one over the line above it. */
const LAST: [Point, Point] = [[60, 1010], [760, 1120]];
const ABOVE: [Point, Point] = [[420, 900], [760, 1000]];

const boxes = (page: Page) => page.locator('.stage .carry-mark');
/** The boxes that can be seen: some are only shown while marking. */
const boxesSeen = (page: Page) => boxes(page).filter({ visible: true });
const turnSign = (page: Page) => page.locator('.stage .carry-turn');

async function takeTurnEarly(page: Page) {
  await take(page, 'p');
  await page.getByRole('button', { name: 'More tools and palette options' }).click();
  await page.locator('.tool-tile', { hasText: 'Turn early' }).click();
  await expect(page.locator('.palette-menu')).toHaveCount(0);
  await expect(page.locator('.annotate-hint')).toContainText('Find a rest');
}
async function carry(page: Page, ...drags: [Point, Point][]) {
  await takeTurnEarly(page);
  for (const [from, to] of drags) await drag(page, from, to);
  await stopAnnotating(page);
}

/** The bars brought forward on screen, and which part of their page they are, as fractions of it. */
const strips = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.stage .carried')].map((el) => {
      const sheet = el.querySelector<HTMLElement>('.sheet')!;
      const [r, q] = [el.getBoundingClientRect(), sheet.getBoundingClientRect()];
      return { page: sheet.dataset.page, state: sheet.dataset.state, top: r.top, left: r.left, width: r.width, height: r.height, part: [(r.left - q.left) / q.width, (r.top - q.top) / q.height, r.width / q.width, r.height / q.height] };
    }),
  );
const stripPages = async (page: Page) => (await strips(page)).map((s) => s.page);

/** Where a drawn box lies on its page, in the same fractions. */
async function partOf(page: Page, [[x0, y0], [x1, y1]]: [Point, Point]) {
  const sheet = (await page.locator('.stage .sheet').first().boundingBox())!;
  return [(x0 - sheet.x) / sheet.width, (y0 - sheet.y) / sheet.height, (x1 - x0) / sheet.width, (y1 - y0) / sheet.height];
}
const near = (got: number[], want: number[]) => got.every((n, i) => Math.abs(n - want[i]) < 0.004);

/** The bars and the page below them all fit on the screen. */
const fits = (page: Page) =>
  page.evaluate(() => {
    const frame = document.querySelector('.stage .viewer')!.getBoundingClientRect();
    return [...document.querySelectorAll('.stage .leaf, .stage .leaf-page')].every((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= frame.top - 1 && r.bottom <= frame.bottom + 1;
    });
  });

test.describe('one page at a time', () => {
  test.beforeEach(({ page }) => openScore(page));

  test('boxed bars show again at the top of the next page, exactly those', async ({ page }) => {
    const want = await partOf(page, LAST);
    await takeTurnEarly(page);
    await drag(page, ...LAST);
    await expect(toast(page)).toContainText('top of page 2');
    await expect(boxes(page)).toHaveCount(1);
    await expect(turnSign(page)).toHaveCount(1);
    await stopAnnotating(page);
    await turn(page, 'ArrowRight', '2');
    await expect.poll(async () => (await strips(page)).map((s) => [s.page, s.state])).toEqual([['1', 'ready']]);
    expect(near((await strips(page))[0].part, want)).toBe(true);
    expect(await fits(page)).toBe(true);
  });

  test('the bars are drawn ahead, so they are there the moment the page turns', async ({ page }) => {
    await carry(page, LAST);
    // Drawing ahead waits for a quiet moment.
    await page.waitForTimeout(500);
    const state = await page.evaluate(
      () =>
        new Promise((found) => {
          const look = () => {
            const sheet = document.querySelector<HTMLElement>('.stage .carried .sheet');
            if (sheet) found(sheet.dataset.state);
            else requestAnimationFrame(look);
          };
          look();
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        }),
    );
    expect(state).toBe('ready');
  });

  test('what is written on the bars up there is on their own page', async ({ page, cdp }) => {
    await carry(page, LAST);
    await turn(page, 'ArrowRight', '2');
    await expect.poll(() => stripPages(page)).toEqual(['1']);
    const [strip] = await strips(page);
    const [x, y] = [strip.left + strip.width / 2, strip.top + strip.height / 2];
    await penStroke(cdp, Array.from({ length: 13 }, (_, i): Point => [x - 60 + i * 10, y + Math.sin(i) * 6]));
    await stopAnnotating(page);
    await turn(page, 'ArrowLeft', '1');
    // The middle of the box, where it was written.
    const ink = (await page.locator('.stage .ink-main > path').boundingBox())!;
    expect(Math.abs(ink.x + ink.width / 2 - 410)).toBeLessThan(8);
    expect(Math.abs(ink.y + ink.height / 2 - 1065)).toBeLessThan(8);
  });

  test('undo takes the bars away again, and redo brings them back', async ({ page }) => {
    await carry(page, LAST);
    await page.keyboard.press('Control+z');
    await expect(boxes(page)).toHaveCount(0);
    await turn(page, 'ArrowRight', '2');
    expect(await stripPages(page)).toEqual([]);
    await turn(page, 'ArrowLeft', '1');
    await page.keyboard.press('Control+Shift+z');
    await expect(boxes(page)).toHaveCount(1);
    await turn(page, 'ArrowRight', '2');
    await expect.poll(() => stripPages(page)).toEqual(['1']);
  });

  test('two boxes show in reading order, a part of a line where it was', async ({ page }) => {
    const want = await partOf(page, ABOVE);
    await carry(page, LAST, ABOVE);
    await turn(page, 'ArrowRight', '2');
    await expect.poll(() => stripPages(page)).toEqual(['1', '1']);
    const [first, second] = await strips(page);
    expect(near(first.part, want)).toBe(true);
    expect(first.top).toBeLessThan(second.top);
    expect(first.left).toBeGreaterThan(second.left + 200);
    expect(await fits(page)).toBe(true);
  });

  test('the eraser removes a box only by its edge', async ({ page }) => {
    await carry(page, LAST, ABOVE);
    await take(page, 'e');
    // Inside the lower box, where there may be other marks to erase.
    await drag(page, [300, 1065], [330, 1065]);
    await expect(boxes(page)).toHaveCount(2);
    await drag(page, [200, 1000], [200, 1020]);
    await expect(boxes(page)).toHaveCount(1);
  });

  test('the boxes are kept after a reload, and the page edges still turn', async ({ page }) => {
    await carry(page, LAST);
    await page.reload();
    await ready(page);
    await turn(page, 'ArrowRight', '2');
    await expect.poll(() => stripPages(page)).toEqual(['1']);
    await page.touchscreen.tap(780, 600);
    await onPage(page, '3');
    expect(await stripPages(page)).toEqual([]);
  });

  test('when the next page is cut, the bars go to the one after it', async ({ page }) => {
    await carry(page, LAST);
    await turn(page, 'ArrowRight', '2');
    await take(page, 'c');
    await page.getByRole('button', { name: 'Cut all of page 2' }).click();
    await stopAnnotating(page);
    await turn(page, 'ArrowLeft', '1');
    await turn(page, 'ArrowRight', '3');
    await expect.poll(() => stripPages(page)).toEqual(['1']);
    // They are a help on screen only: the copy has its pages as they were.
    const { bytes } = await exportPdf(page, 'all');
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(24);
  });

  test('with half-page turns, a page with bars brought forward turns in one go', async ({ page }) => {
    await toggleSetting(page, 'Half-page turns');
    await turn(page, 'ArrowRight', '1,2');
    await turn(page, 'ArrowLeft', '1');
    await carry(page, LAST);
    await turn(page, 'ArrowRight', '2');
    await expect(page.locator('.stage .leaf-next')).toHaveCount(0);
    await expect.poll(() => stripPages(page)).toEqual(['1']);
    await turn(page, 'ArrowLeft', '1');
    await turn(page, 'ArrowRight', '2');
    // The next page has none, so it turns by half.
    await turn(page, 'ArrowRight', '2,3');
    await turn(page, 'ArrowRight', '3');
    expect(await stripPages(page)).toEqual([]);
    await turn(page, 'ArrowLeft', '2,3');
    await turn(page, 'ArrowLeft', '2');
    await turn(page, 'ArrowLeft', '1');
    await expect(page.locator('.stage .leaf-next')).toHaveCount(0);
  });

  test('scrolling needs no early turns: the boxes only show while marking', async ({ page }) => {
    await chooseSetting(page, 'Layout', 'Scroll');
    await takeTurnEarly(page);
    await drag(page, [60, 800], [760, 900]);
    await expect(toast(page)).toContainText('Turn pages layout');
    await expect(boxesSeen(page)).toHaveCount(1);
    await stopAnnotating(page);
    await expect(boxesSeen(page)).toHaveCount(0);
    await expect(turnSign(page)).toHaveCount(0);
    expect(await strips(page)).toEqual([]);
    await chooseSetting(page, 'Layout', 'Turn pages');
    await expect(boxesSeen(page)).toHaveCount(1);
  });

  test('on the last page it says there is nowhere to bring the bars', async ({ page }) => {
    await turn(page, 'End', '24');
    await takeTurnEarly(page);
    await drag(page, [60, 800], [760, 900]);
    await expect(toast(page)).toContainText('no page after');
    await expect(boxes(page)).toHaveCount(0);
  });
});

test.describe('with two pages on screen', () => {
  test.use({ viewport: LANDSCAPE });
  test('only bars on the right-hand page go over, to the top of the next pair', async ({ page }) => {
    await openScore(page);
    const boxAtFoot = async (n: number): Promise<[Point, Point]> => {
      const b = (await page.locator(`.stage .sheet[data-page="${n}"]`).boundingBox())!;
      return [[b.x + 30, b.y + b.height * 0.86], [b.x + b.width - 30, b.y + b.height * 0.97]];
    };
    await takeTurnEarly(page);
    await drag(page, ...(await boxAtFoot(2)));
    await expect(toast(page)).toContainText('top of page 3');
    await drag(page, ...(await boxAtFoot(1)));
    await expect(toast(page)).toContainText('beside this one');
    await expect(boxesSeen(page)).toHaveCount(2);
    await stopAnnotating(page);
    await expect(boxesSeen(page)).toHaveCount(1);
    await expect(turnSign(page)).toHaveCount(1);
    await turn(page, 'ArrowRight', '3,4');
    await expect.poll(() => stripPages(page)).toEqual(['2']);
    // Above page 3, on the left.
    expect((await strips(page))[0].left).toBeLessThan(590);
    expect(await fits(page)).toBe(true);
    expect(await pagesShown(page)).toBe('3,4');
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });
  test('the menu with all the tools fits', async ({ page }) => {
    await openScore(page);
    await take(page, 'p');
    await page.getByRole('button', { name: 'More tools and palette options' }).click();
    const menu = page.locator('.palette-menu');
    await expect(menu.locator('.tool-tile', { hasText: 'Turn early' })).toBeVisible();
    await expect(menu).toBeInViewport({ ratio: 1 });
  });
});
