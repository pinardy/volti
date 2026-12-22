import type { Page } from '@playwright/test';
import { expect, onPage, openScore, ready, stopAnnotating, storedScore, take, test, toast, toggleSetting, turn } from './helpers';

const namer = (page: Page) => page.locator('.place-namer input');
const marks = (page: Page) => page.locator('.stage .place');
const drawer = (page: Page) => page.getByRole('complementary', { name: 'Go to a bar or letter' });

async function mark(page: Page, label: string, at: [number, number]) {
  await page.mouse.click(...at);
  await expect(namer(page)).toBeFocused();
  await page.keyboard.type(label);
  await page.keyboard.press('Enter');
  await expect(namer(page)).toHaveCount(0);
}
/** Letters A and B on page 1, bar 17 on page 2, 40 on page 3 and 99 on page 5. */
async function markAll(page: Page) {
  await take(page, 'm');
  await mark(page, 'a', [300, 300]);
  await mark(page, 'b', [300, 700]);
  for (const [n, bar] of [[2, '17'], [3, '40'], [4, ''], [5, '99']] as const) {
    await turn(page, 'ArrowRight', String(n));
    if (bar) await mark(page, bar, [120, 110]);
  }
  await stopAnnotating(page);
}
async function goTo(page: Page, query: string) {
  await page.keyboard.press('g');
  await expect(drawer(page).getByRole('textbox')).toBeFocused();
  await page.keyboard.type(query);
  await page.keyboard.press('Enter');
}

test.beforeEach(({ page }) => openScore(page));

test('with nothing marked yet, going to a bar explains itself and starts marking', async ({ page }) => {
  await page.keyboard.press('g');
  await expect(drawer(page)).toContainText('Mark the rehearsal letters');
  await page.getByRole('button', { name: 'Mark bars and letters' }).click();
  await expect(drawer(page)).toHaveCount(0);
  await page.mouse.click(300, 300);
  await expect(namer(page)).toBeFocused();
});

test('tapping on keeps the letter just typed and offers the next one', async ({ page }) => {
  await take(page, 'm');
  await page.mouse.click(300, 300);
  await expect(namer(page)).toBeFocused();
  await page.keyboard.type('a');
  await page.mouse.click(300, 700);
  await expect(namer(page)).toHaveValue('B');
  await expect(marks(page)).toHaveText(['A']);
  await page.keyboard.press('Enter');
  await expect(marks(page)).toHaveText(['A', 'B']);
});

test('tapping a mark renames it; marks are hidden while reading', async ({ page }) => {
  await take(page, 'm');
  await mark(page, '100', [120, 110]);
  await page.mouse.click(120, 110);
  await expect(namer(page)).toHaveValue('100');
  await expect(namer(page)).toBeFocused();
  await page.keyboard.type('99');
  await page.keyboard.press('Enter');
  await expect(marks(page)).toHaveText(['99']);
  await stopAnnotating(page);
  await expect(marks(page)).toHaveCount(0);
});

test('going to a letter turns to its page and points it out', async ({ page }) => {
  await markAll(page);
  await goTo(page, 'b');
  await onPage(page, '1');
  await expect(page.locator('.jump-flash')).toHaveCount(1);
  await expect(drawer(page)).toHaveCount(0);
});

test('a bar that is not marked is worked out from those around it', async ({ page }) => {
  await markAll(page);
  await goTo(page, 'bar 45');
  await onPage(page, '3');
  await expect(toast(page)).toContainText('Count on 5 bars from bar 40');
  await expect(drawer(page)).toHaveCount(0);
  await goTo(page, '72');
  await onPage(page, '4');
  await expect(toast(page)).toContainText('should be about here');
});

test('a letter that is not marked is said to be missing, and the marked ones are a tap away', async ({ page }) => {
  await markAll(page);
  await goTo(page, 'Q');
  await expect(drawer(page)).toContainText('“Q” is not marked');
  await page.getByRole('button', { name: 'Go to letter A, page 1' }).click();
  await onPage(page, '1');
});

test('marks are kept after a reload', async ({ page }) => {
  await take(page, 'm');
  await mark(page, 'a', [300, 300]);
  await expect.poll(async () => (await storedScore(page)).places?.map((p) => p.label)).toEqual(['A']);
  await page.reload();
  await ready(page);
  await page.keyboard.press('g');
  await expect(page.getByRole('button', { name: 'Go to letter A, page 1' })).toBeVisible();
});

test('with a finger, the box to name a bar or type text keeps the keyboard', async ({ page }) => {
  await toggleSetting(page, 'Stylus only');
  await take(page, 'm');
  await page.touchscreen.tap(300, 300);
  await expect(namer(page)).toBeFocused();
  // The browser sends mouse events after a tap; they must not take the keyboard away.
  await page.waitForTimeout(400);
  await expect(namer(page)).toBeFocused();
  await page.keyboard.type('a');
  await page.touchscreen.tap(300, 700);
  await expect(namer(page)).toHaveValue('B');
  await page.waitForTimeout(400);
  await expect(namer(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await take(page, 't');
  await page.touchscreen.tap(300, 900);
  await expect(page.locator('textarea.text-editor')).toBeFocused();
  await page.waitForTimeout(400);
  await expect(page.locator('textarea.text-editor')).toBeFocused();
});

test('a name typed just before Done or another tool is kept, a suggestion nobody touched is not', async ({ page }) => {
  await take(page, 'm');
  await page.mouse.click(300, 300);
  await expect(namer(page)).toBeFocused();
  await page.keyboard.type('a');
  await page.locator('.palette-done').click();
  await expect(namer(page)).toHaveCount(0);
  await expect.poll(async () => (await storedScore(page)).places?.map((p) => p.label)).toEqual(['A']);
  await take(page, 'm');
  await page.mouse.click(300, 700);
  await expect(namer(page)).toHaveValue('B');
  await page.locator('.palette-done').click();
  await expect(namer(page)).toHaveCount(0);
  await take(page, 'm');
  await expect(marks(page)).toHaveCount(1);
});
