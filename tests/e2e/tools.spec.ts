import type { Locator, Page } from '@playwright/test';
import { expect, LANDSCAPE, onPage, openScore, PHONE, pressAndHold, test, toast, type Point } from './helpers';

test.use({ strictConsole: true });

const card = (page: Page) => page.locator('.tools-card');
const message = (page: Page) => toast(page).locator('span');
/** Where something is once it has stopped moving: the card and a message both slide up as they appear. */
const settled = async (part: Locator) => {
  await part.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  return (await part.boundingBox())!;
};
/** How far two things on screen lie over each other, as an area. Nothing when they only touch. */
const overlap = async (a: Locator, b: Locator) => {
  const [p, q] = [await settled(a), await settled(b)];
  return Math.max(0, Math.min(p.x + p.width, q.x + q.width) - Math.max(p.x, q.x)) * Math.max(0, Math.min(p.y + p.height, q.y + q.height) - Math.max(p.y, q.y));
};

/** Each screen with a spot on its page that the card does not cover, to press and hold. */
const SCREENS: [name: string, viewport: { width: number; height: number }, spot: Point][] = [
  ['a tablet held upright', { width: 820, height: 1180 }, [600, 400]],
  ['a phone', PHONE, [195, 200]],
  ['a tablet on its side', LANDSCAPE, [800, 300]],
];

for (const [name, viewport, spot] of SCREENS) {
  test.describe(`on ${name}`, () => {
    test.use({ viewport });

    test('a message keeps clear of the practice tools, whichever of them is showing', async ({ page, cdp }) => {
      await openScore(page);
      await page.getByRole('button', { name: 'Metronome and tuner' }).click();
      await expect(card(page)).toBeVisible();
      // The card is a different height for each tool.
      for (const tool of ['Metronome', 'Tuner', 'Drone']) {
        await card(page).getByRole('tab', { name: tool }).click();
        await page.getByRole('button', { name: /Performance lock/ }).click();
        await expect(message(page)).toContainText('Press and hold the lock');
        await expect(message(page)).toBeInViewport({ ratio: 1 });
        expect(await overlap(message(page), card(page)), tool).toBe(0);
      }
      // With the bars out of the way the card sits lower. A message with a button in it would take the taps meant for what it covers.
      await card(page).getByRole('tab', { name: 'Metronome' }).click();
      await page.keyboard.press('ArrowRight');
      await onPage(page, viewport === LANDSCAPE ? '3,4' : '2');
      await expect(page.locator('.app.bars-off')).toHaveCount(1);
      await pressAndHold(page, cdp, spot);
      await expect(message(page).getByRole('button', { name: 'Undo' })).toBeVisible();
      await expect(message(page)).toBeInViewport({ ratio: 1 });
      expect(await overlap(message(page), card(page)), 'with the bars hidden').toBe(0);
      await card(page).getByRole('button', { name: 'Start' }).click({ trial: true });
    });

    test('with the way back on offer as well, the message, the button and the tools keep clear of each other', async ({ page }) => {
      await openScore(page);
      await page.getByRole('button', { name: 'Metronome and tuner' }).click();
      await expect(card(page)).toBeVisible();
      await page.keyboard.press('End');
      const back = page.getByRole('button', { name: 'Back to page 1' });
      await expect(back).toBeVisible();
      await page.getByRole('button', { name: /Performance lock/ }).click();
      await expect(message(page)).toContainText('Press and hold the lock');
      await expect(message(page)).toBeInViewport({ ratio: 1 });
      await expect(back).toBeInViewport({ ratio: 1 });
      expect(await overlap(message(page), back), 'message and button').toBe(0);
      expect(await overlap(message(page), card(page)), 'message and tools').toBe(0);
      expect(await overlap(back, card(page)), 'button and tools').toBe(0);
    });
  });
}
