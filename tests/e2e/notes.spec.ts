import type { Page } from '@playwright/test';
import { expect, onPage, openScore, penStroke, stopAnnotating, storedItems, strokes, take, test, toggleSetting } from './helpers';

const card = (page: Page) => page.locator('.note-card');
const words = (page: Page) => page.locator('.note-card textarea');
/** The little yellow slip a note folds into. */
const slips = (page: Page) => page.locator('.stage .ink-main > g:has(path[fill="#ffdf5a"]):not(.hover-mark)');

/** A note at (600, 200), and nothing else going on. */
async function note(page: Page, text: string) {
  await take(page, 'n');
  await page.mouse.click(600, 200);
  await expect(words(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.mouse.click(200, 1000);
  await expect(card(page)).toHaveCount(0);
  await expect(slips(page)).toHaveCount(1);
}

test.beforeEach(({ page }) => openScore(page));

test('a note is written on a card and folds into an icon; the tap that closes it starts nothing else', async ({ page }) => {
  await note(page, 'Breathe here\nask about the bowing, p');
  await expect.poll(() => storedItems(page, 1)).toMatchObject([{ type: 'note', text: 'Breathe here\nask about the bowing, p' }]);
});

test('a tap opens a note while reading, and its words can be changed', async ({ page, cdp }) => {
  await note(page, 'Breathe here');
  await stopAnnotating(page);
  await page.mouse.click(600, 200);
  await expect(words(page)).toHaveValue('Breathe here');
  await words(page).fill('Changed Überraschung');
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  // The stylus opens it too, without starting to draw.
  await penStroke(cdp, [[600, 200]]);
  await expect(words(page)).toHaveValue('Changed Überraschung');
  await expect(page.locator('.palette')).toHaveCount(0);
  await card(page).getByRole('button', { name: 'Done' }).click();
  await expect(card(page)).toHaveCount(0);
});

test('a tap with the pen in hand reads the note and leaves no dot on it', async ({ page, cdp }) => {
  await note(page, 'Breathe here');
  await take(page, 'p');
  await penStroke(cdp, [[600, 200], [600.5, 200.4]]);
  await expect(card(page)).toBeVisible();
  await expect(strokes(page)).toHaveCount(0);
  await expect.poll(async () => (await storedItems(page, 1)).length).toBe(1);
});

test('dragging a note with the note tool moves it without opening it', async ({ page }) => {
  await note(page, 'Breathe here');
  await page.mouse.move(600, 200);
  await page.mouse.down();
  await page.mouse.move(640, 260, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => {
    const box = (await slips(page).boundingBox())!;
    return Math.hypot(box.x + box.width / 2 - 640, box.y + box.height / 2 - 260);
  }).toBeLessThan(3);
  await expect(card(page)).toHaveCount(0);
});

test('with a finger: write, reopen, delete and undo', async ({ page }) => {
  await toggleSetting(page, 'Stylus only');
  await take(page, 'n');
  await page.touchscreen.tap(400, 500);
  await expect(words(page)).toBeFocused();
  // The browser sends mouse events after a tap; they must not take the keyboard away.
  await page.waitForTimeout(400);
  await expect(words(page)).toBeFocused();
  await page.keyboard.type('by finger');
  await card(page).getByRole('button', { name: 'Done' }).tap();
  await expect(card(page)).toHaveCount(0);
  await expect(slips(page)).toHaveCount(1);
  await page.touchscreen.tap(400, 500);
  await expect(words(page)).toHaveValue('by finger');
  await card(page).getByRole('button', { name: 'Delete' }).tap();
  await expect(slips(page)).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(slips(page)).toHaveCount(1);
});

test('with a note open, a tap at the edge of the page closes it; the next one turns the page', async ({ page }) => {
  await note(page, 'Breathe here');
  await stopAnnotating(page);
  await page.touchscreen.tap(600, 200);
  await expect(card(page)).toBeVisible();
  await page.touchscreen.tap(780, 600);
  await expect(card(page)).toHaveCount(0);
  await onPage(page, '1');
  await page.touchscreen.tap(780, 600);
  await onPage(page, '2');
});
