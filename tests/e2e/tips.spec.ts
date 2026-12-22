import type { Page } from '@playwright/test';
import { HINTS, PATIENCE_MS, type Hint } from '../../src/hints';
import { TOOL_KEYS } from '../../src/types';
import { chooseSetting, circle, drag, expect, menuItem, openScore, penHeld, PHONE, pressAndHold, ready, RULED, showBars, strokes, take, tapWith, test, toast, touch, turn, type Point } from './helpers';

const tips = (page: Page) => page.getByRole('complementary', { name: 'Tips' });
const hint = (page: Page, name: Hint) => page.locator('.toast', { hasText: HINTS[name].text });
const undoButton = (page: Page) => page.locator('.palette').getByRole('button', { name: 'Undo', exact: true });
/** What is remembered on the device, not in memory. */
const seen = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<unknown>((resolve) => {
        const open = indexedDB.open('leggio');
        open.onsuccess = () => {
          const q = open.result.transaction('kv').objectStore('kv').get('hintsSeen');
          q.onsuccess = () => {
            open.result.close();
            resolve(q.result);
          };
        };
      }),
  );
/** Longer than a hint would wait for its chance. */
const noHint = async (page: Page) => {
  await page.waitForTimeout(PATIENCE_MS / 4);
  for (const name of Object.keys(HINTS) as Hint[]) await expect(hint(page, name)).toHaveCount(0);
};

/** Lines that are nearly straight, and not held. */
async function lines(page: Page, count: number, from = 300) {
  const before = await strokes(page).count();
  for (let i = 0; i < count; i++) await drag(page, [200, from + i * 40], [500, from + 4 + i * 40]);
  await expect(strokes(page)).toHaveCount(before + count);
}
async function undoTwice(page: Page) {
  await undoButton(page).click();
  await undoButton(page).click();
}
async function moveWithSelect(page: Page) {
  await take(page, 'v');
  await drag(page, [350, 302], [380, 360]);
}

test.describe('the panel', () => {
  test('opens and closes with a question mark, and lists every tool with its key', async ({ page }) => {
    await openScore(page);
    await page.keyboard.press('?');
    await expect(tips(page)).toBeVisible();
    const keys = await tips(page).locator('.tip-tools kbd').allTextContents();
    expect(keys.map((k) => k.toLowerCase())).toEqual(Object.keys(TOOL_KEYS));
    await expect(tips(page).locator('.tip-tools li', { hasText: 'Highlighter' }).locator('kbd')).toHaveText('H');
    await page.keyboard.press('?');
    await expect(tips(page)).toHaveCount(0);
    await page.keyboard.press('?');
    await page.keyboard.press('Escape');
    await expect(tips(page)).toHaveCount(0);
  });

  test('opens without a score, and not while typing or over another panel', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: /Add PDFs/ }).first().waitFor();
    await page.keyboard.press('?');
    await expect(tips(page)).toBeVisible();
    await tips(page).getByRole('button', { name: 'Close' }).click();
    await openScore(page);
    await page.getByRole('button', { name: 'Bookmarks and jump links' }).click();
    await page.keyboard.press('?');
    await page.getByRole('textbox', { name: 'Bookmark name' }).press('?');
    await expect(page.getByRole('textbox', { name: 'Bookmark name' })).toHaveValue('?');
    await expect(tips(page)).toHaveCount(0);
  });

  test('speaks of the layout in use', async ({ page }) => {
    await openScore(page);
    await page.keyboard.press('?');
    await expect(tips(page)).toContainText('A swipe does too');
    await page.keyboard.press('Escape');
    await chooseSetting(page, 'Layout', 'Scroll');
    await page.keyboard.press('?');
    await expect(tips(page)).toContainText('by a screen');
    await expect(tips(page)).not.toContainText('A swipe does too');
  });

  test.describe('on a phone', () => {
    test.use({ viewport: PHONE });
    test('fits, and scrolls to its end, also with the keys', async ({ page, cdp }) => {
      await openScore(page);
      await page.keyboard.press('?');
      const body = tips(page).locator('.tips');
      await expect(body).toBeFocused();
      expect(await body.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      // Once it has slid in, all of it is on the screen.
      await expect(tips(page)).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('PageDown');
      await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(200);
      // The page underneath did not turn.
      await expect(page.locator('.stage .sheet').first()).toHaveAttribute('data-page', '1');
      const before = await body.evaluate((el) => el.scrollTop);
      await touch(cdp, 'touchStart', [[200, 700]]);
      for (let i = 1; i <= 8; i++) await touch(cdp, 'touchMove', [[200, 700 - i * 40]]);
      await touch(cdp, 'touchEnd', []);
      await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(before);
      await page.keyboard.press('End');
      await expect(tips(page).getByText('Remove what is selected')).toBeInViewport();
    });
  });
});

test.describe('hints', () => {
  test.beforeEach(({ page }) => openScore(page));

  test('undoing with the button twice brings up the tap with two fingers, once ever', async ({ page }) => {
    await take(page, 'p');
    await lines(page, 3);
    await undoButton(page).click();
    await noHint(page);
    await undoButton(page).click();
    await expect(hint(page, 'undo')).toBeVisible();
    await expect.poll(() => seen(page)).toEqual(['undo']);
    await page.reload();
    await ready(page);
    await take(page, 'p');
    await lines(page, 3);
    await undoTwice(page);
    await noHint(page);
  });

  test('someone who taps with two fingers is not told about it', async ({ page, cdp }) => {
    await take(page, 'p');
    await lines(page, 3);
    await tapWith(cdp, [[300, 900], [380, 900]]);
    await expect(strokes(page)).toHaveCount(2);
    await expect.poll(() => seen(page)).toEqual(['undo']);
    await undoTwice(page);
    await noHint(page);
  });

  test('four rough lines or circles bring up holding still, but not in the middle of a stroke', async ({ page }) => {
    await take(page, 'p');
    await lines(page, 3);
    const round = circle(300, 700, 80, 60);
    await page.mouse.move(...round[0]);
    await page.mouse.down();
    for (const p of round) await page.mouse.move(...p);
    await page.mouse.up();
    // The next stroke, a slur, begins at once and takes a while.
    await page.mouse.move(200, 900);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) await page.mouse.move(200 + i * 10, 900 - 50 * Math.sin((i / 20) * Math.PI));
    await noHint(page);
    await page.mouse.up();
    await expect(hint(page, 'straighten')).toBeVisible();
  });

  test('someone who holds still is not told about it', async ({ page, cdp }) => {
    await take(page, 'p');
    const straight: Point[] = [[200, 800], [300, 801], [400, 800], [500, 802]];
    await penHeld(cdp, straight, () => expect(strokes(page)).toHaveAttribute('d', RULED));
    await expect.poll(() => seen(page)).toEqual(['straighten']);
    await lines(page, 5);
    await noHint(page);
  });

  test('moving a marking with Select brings up holding the pen on it, and no second hint follows', async ({ page }) => {
    await take(page, 'p');
    await lines(page, 1);
    await moveWithSelect(page);
    await expect(hint(page, 'grab')).toBeVisible();
    // Enough for the next hint, on another visit.
    await take(page, 'p');
    await lines(page, 3, 600);
    await undoTwice(page);
    await expect(toast(page)).toBeEmpty({ timeout: 9000 });
    await noHint(page);
    expect(await seen(page)).toEqual(['grab']);
  });

  test('zooming in to read, twice, brings up the magnifying glass', async ({ page, cdp }) => {
    const pinch = async () => {
      await touch(cdp, 'touchStart', [[350, 500]]);
      await touch(cdp, 'touchStart', [[350, 500], [450, 500]]);
      for (let i = 1; i <= 6; i++) await touch(cdp, 'touchMove', [[350 - i * 15, 500], [450 + i * 15, 500]]);
      await touch(cdp, 'touchEnd', []);
      await expect(page.locator('.zoom-reset')).toBeVisible();
    };
    await pinch();
    await page.locator('.zoom-reset').click();
    await expect(page.locator('.zoom-reset')).toHaveCount(0);
    await noHint(page);
    await pinch();
    await expect(hint(page, 'loupe')).toBeVisible();
    // It is where the hint says.
    await menuItem(page, 'Magnifying glass');
    await expect(page.locator('.loupe')).toBeVisible();
  });

  test('someone who has the magnifying glass out is not told about it', async ({ page }) => {
    await menuItem(page, 'Magnifying glass');
    await expect.poll(() => seen(page)).toEqual(['loupe']);
  });

  test('a hint does not take the place of a message that offers Undo', async ({ page }) => {
    await take(page, 'c');
    await drag(page, [40, 30], [780, 1130]);
    await expect(toast(page).getByRole('button', { name: 'Undo' })).toBeVisible();
    await take(page, 'p');
    await lines(page, 1);
    await moveWithSelect(page);
    await page.waitForTimeout(PATIENCE_MS / 4);
    await expect(toast(page).getByRole('button', { name: 'Undo' })).toBeVisible();
    // Its turn comes once that has gone by itself.
    await expect(hint(page, 'grab')).toBeVisible({ timeout: 9000 });
  });

  test('locked for a performance, nothing is brought up', async ({ page }) => {
    await page.clock.install();
    await take(page, 'p');
    await lines(page, 1);
    // Time stands still from here, so that the lock is on before the hint is due.
    await page.clock.pauseAt(Date.now() + 60_000);
    await moveWithSelect(page);
    await page.locator('.palette-done').click();
    await page.getByRole('button', { name: /Performance lock/ }).hover();
    await page.mouse.down();
    await page.clock.runFor(750);
    await expect(page.locator('.app.is-locked')).toHaveCount(1);
    await page.mouse.up();
    await expect(toast(page)).toContainText('Locked');
    // Long enough for that message to go and for a hint to come after it.
    for (let ms = 0; ms <= PATIENCE_MS; ms += 500) {
      await page.clock.runFor(500);
      await expect(hint(page, 'grab')).toHaveCount(0);
    }
    await expect(toast(page)).toBeEmpty();
    expect(await seen(page)).toBeUndefined();
  });
});

test.describe('the hint about flags', () => {
  /** Some minutes with a score, and then a pause. */
  const playFor = async (page: Page, minutes: number) => {
    for (const n of [2, 3, 4, 5]) await turn(page, 'ArrowRight', String(n));
    await page.clock.fastForward(minutes * 60_000);
    await turn(page, 'ArrowRight', '6');
  };

  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await openScore(page);
  });

  test('waits until the bars are brought back after some minutes of playing', async ({ page }) => {
    await playFor(page, 1);
    await showBars(page);
    await noHint(page);
    await page.clock.fastForward(3 * 60_000);
    await turn(page, 'ArrowRight', '7');
    await noHint(page);
    await showBars(page);
    await expect(hint(page, 'flag')).toBeVisible();
  });

  test('is not for someone who has flagged a spot', async ({ page, cdp }) => {
    await pressAndHold(page, cdp, [300, 500]);
    await expect(page.locator('.stage .flag')).toHaveCount(1);
    await playFor(page, 4);
    await showBars(page);
    await noHint(page);
    expect(await seen(page)).toEqual(['flag']);
  });
});
