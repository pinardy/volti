import type { CDPSession, Locator, Page } from '@playwright/test';
import { expect, LANDSCAPE, line, openScore, pen, penStroke, PHONE, ready, storedItems, strokes, take, test, toast, toggleSetting, touch, type Point } from './helpers';

test.beforeEach(({ page }) => openScore(page));

const DOCKS = ['Left', 'Right', 'Bottom'];
const menu = (page: Page) => page.locator('.palette-menu');
const more = (page: Page) => page.getByRole('button', { name: 'More tools and palette options' });

async function dockAt(page: Page, dock: string) {
  await more(page).click();
  await menu(page).getByRole('radio', { name: dock }).click();
  await expect(page.locator(`.palette-wrap.dock-${dock.toLowerCase()}`)).toBeVisible();
}

test.describe('the More tools menu', () => {
  test('keeps tools that mark the page apart from those that set the score up', async ({ page }) => {
    await take(page, 'p');
    await more(page).click();
    const names = (group: string) => menu(page).getByRole('group', { name: group, exact: true }).getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')));
    await expect(menu(page).getByRole('heading')).toHaveText(['Mark the page', 'Set up the score']);
    expect(await names('Mark the page')).toEqual(['Stamps', 'Text', 'Note', 'Tempo mark', 'Lines and shapes', 'White-out', 'Select', 'Copy part of the page']);
    expect(await names('Set up the score')).toEqual(['Jump link', 'Cut a passage', 'Turn early: bring bars to the next page', 'Mark bars and letters']);
  });

  for (const [screen, viewport] of Object.entries({ 'a phone': PHONE, 'an upright tablet': { width: 820, height: 1180 }, 'a tablet on its side': LANDSCAPE })) {
    test.describe(`on ${screen}`, () => {
      test.use({ viewport });
      test('fits whole wherever the palette sits, and Done stays in reach', async ({ page }) => {
        await take(page, 'p');
        for (const dock of DOCKS) {
          await dockAt(page, dock);
          await expect(menu(page)).toBeInViewport({ ratio: 1 });
          // Nothing in it has to be scrolled to.
          for (const item of [menu(page).getByRole('heading').first(), menu(page).getByRole('radio', { name: 'Bottom' })]) await expect(item).toBeInViewport({ ratio: 1 });
          await more(page).click();
          await expect(menu(page)).toHaveCount(0);
          await expect(page.locator('.palette')).toBeInViewport({ ratio: 1 });
          expect(await hitArea(page.getByRole('button', { name: 'Done annotating' }))).toEqual({ width: true, height: true });
        }
      });
    });
  }
});

/** Whether a press up to 20 px from the middle of a button, each way, still lands on it. */
const hitArea = (button: Locator) =>
  button.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const lands = (dx: number, dy: number) => el.contains(document.elementFromPoint(x + dx, y + dy));
    return { width: lands(-19.5, 0) && lands(19.5, 0), height: lands(0, -19.5) && lands(0, 19.5) };
  });

test('colours, the size button and the choice of side are easy to hit', async ({ page }) => {
  await take(page, 'p');
  for (const dock of DOCKS) {
    await dockAt(page, dock);
    const small: Locator[] = await menu(page).getByRole('radio').all();
    expect(small).toHaveLength(3);
    for (const button of small) expect(await hitArea(button), `${await button.textContent()}, ${dock}`).toEqual({ width: true, height: true });
    await more(page).click();
    const palette = [...(await page.locator('.palette-colours .swatch').all()), page.locator('.palette .size-btn')];
    expect(palette).toHaveLength(4);
    for (const button of palette) expect(await hitArea(button), `${await button.getAttribute('aria-label')}, ${dock}`).toEqual({ width: true, height: true });
  }
  await page.locator('.palette .size-btn').click();
  const colours = await page.locator('.size-picker-colours .swatch').all();
  expect(colours.length).toBeGreaterThan(5);
  for (const colour of colours) expect(await hitArea(colour), 'in the full set').toEqual({ width: true, height: true });
});

test.describe('a finger with stylus only on', () => {
  const offer = (page: Page) => toast(page).getByRole('button', { name: 'Turn on' });
  const pencil = (page: Page) => page.locator('.topbar').getByRole('button', { name: 'Annotate', exact: true });

  /** One contact dragged over the page: `radius` in pixels, 8 for a fingertip. */
  async function slide(cdp: CDPSession, points: Point[], radius = 8) {
    const at = ([x, y]: Point) => [{ x, y, id: 0, radiusX: radius, radiusY: radius }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(points[0]) });
    for (const p of points.slice(1)) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(p) });
    await touch(cdp, 'touchEnd', []);
  }
  const down = (x: number, y = 300) => line([x, y], [x + 30, y + 160], 12);

  /** Nothing is said, given the time it would take. */
  async function silent(page: Page) {
    await page.waitForTimeout(500);
    await expect(toast(page)).toBeEmpty();
  }

  test('one tap lets it draw, and that stays so', async ({ page, cdp }) => {
    await pencil(page).tap();
    await slide(cdp, down(200));
    await expect(offer(page)).toBeVisible();
    await expect(strokes(page)).toHaveCount(0);
    await offer(page).tap();
    await expect(toast(page)).toContainText('To go back');
    // The tap on the button is not a mark.
    await expect(strokes(page)).toHaveCount(0);
    await slide(cdp, down(400));
    await expect(strokes(page)).toHaveCount(1);
    await expect.poll(async () => (await storedItems(page, 1)).length).toBe(1);

    await page.reload();
    await ready(page);
    await expect(strokes(page)).toHaveCount(1);
    await pencil(page).tap();
    await slide(cdp, down(500));
    await expect(strokes(page)).toHaveCount(2);
    await more(page).click();
    await expect(menu(page).getByRole('menuitemcheckbox', { name: /^Draw with a finger/ })).toBeChecked();
  });

  test('the offer keeps still while more strokes are tried, and clear of the palette', async ({ page, cdp }) => {
    // With bars that stay up the palette sits higher.
    await toggleSetting(page, 'Hide the bars when you turn');
    await pencil(page).tap();
    await slide(cdp, down(200));
    await expect(offer(page)).toBeVisible();
    const button = await offer(page).elementHandle();
    await slide(cdp, down(300));
    await slide(cdp, down(400));
    await page.waitForTimeout(300);
    expect(await button!.evaluate((el) => el.isConnected)).toBe(true);
    const message = (await toast(page).locator('span').boundingBox())!;
    expect(message.y + message.height).toBeLessThanOrEqual((await page.locator('.palette').boundingBox())!.y);
  });

  test('a resting hand is not offered it, nor anyone who has used a stylus', async ({ page, cdp }) => {
    await pencil(page).tap();
    // Before the stylus has been seen, the width of the contact tells.
    await slide(cdp, down(500, 700), 60);
    await silent(page);
    await penStroke(cdp, down(200));
    await expect(strokes(page)).toHaveCount(1);
    // Past the moment in which every touch counts as a palm.
    await page.waitForTimeout(700);
    await slide(cdp, down(500, 700));
    await silent(page);

    // On the next visit the hand may come down first.
    await page.reload();
    await ready(page);
    await expect(strokes(page)).toHaveCount(1);
    await pencil(page).tap();
    await slide(cdp, down(500, 700));
    await silent(page);
    await expect(strokes(page)).toHaveCount(1);
  });

  test('the offer goes when a stylus comes down, before the hand can touch it', async ({ page, cdp }) => {
    await pencil(page).tap();
    await slide(cdp, down(500, 700));
    await expect(offer(page)).toBeVisible();
    await pen(cdp, 'down', [200, 300]);
    await expect(offer(page)).toHaveCount(0);
    await pen(cdp, 'move', [260, 340]);
    await pen(cdp, 'up', [260, 340]);
    await expect(strokes(page)).toHaveCount(1);
  });
});
