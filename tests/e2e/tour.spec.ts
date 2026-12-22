import type { Page } from '@playwright/test';
import { HINTS } from '../../src/hints';
import { chooseSetting, circle, drag, expect, LANDSCAPE, onPage, openScore, penStroke, PHONE, pressAndHold, ready, showBars, storedScore, tapWith, test, toast, turn, type Point } from './helpers';

const card = (page: Page) => page.locator('.tour-card');
const title = (page: Page) => card(page).locator('h3');
const step = (page: Page) => card(page).locator('.tour-dots').getAttribute('aria-label');
const strip = (page: Page) => page.locator('.stage .carried');
const annotate = (page: Page) => page.getByRole('button', { name: 'Annotate' });

async function start(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Take the tour' }).click();
  await ready(page);
  await expect(title(page)).toHaveText(/Turn the page|Move through the score/);
}

/** A box round the last line of the page that is on screen, or of the right-hand one of two. */
async function boxLastLine(page: Page) {
  await annotate(page).click();
  await page.getByRole('button', { name: 'More tools and palette options' }).click();
  await page.locator('.tool-tile', { hasText: 'Turn early' }).click();
  // The card of tools slides away first: a box started under it would be a tap on the card.
  await expect(page.locator('.tool-tile')).toHaveCount(0);
  const sheet = (await page.locator('.stage .sheet').last().boundingBox())!;
  await drag(page, [sheet.x + sheet.width * 0.05, sheet.y + sheet.height * 0.8], [sheet.x + sheet.width * 0.95, sheet.y + sheet.height * 0.9]);
}

/** Press and hold with the mouse, as a finger would. */
async function hold(page: Page, at: Point) {
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
}

test('the tour goes through its five steps as each is done, on the sample', async ({ page }) => {
  await start(page);
  await expect(page.locator('.tab.is-active')).toHaveText('A sample for the stand');
  // The step says what the first-run picture says, so that is not shown on top of it, nor afterwards.
  await expect(page.locator('.gesture-hint')).toHaveCount(0);
  expect(await step(page)).toBe('Step 1 of 5');

  await page.mouse.click(790, 600);
  await onPage(page, '2');
  await expect(title(page)).toHaveText('Mark something');
  expect(await step(page)).toBe('Step 2 of 5');
  // The pencil the step speaks of is in the bars, which the turn hid.
  await expect(annotate(page)).toBeVisible();

  await annotate(page).click();
  await drag(page, [300, 500], [420, 560]);
  await expect(title(page)).toHaveText('Now take it back');
  expect(await step(page)).toBe('Step 2 of 5');
  await page.keyboard.press('Control+z');
  await expect(title(page)).toHaveText('Go to letter A');
  await expect(page.locator('.palette')).toHaveCount(0);

  // The sample has its letters marked.
  await page.getByRole('button', { name: 'Go to a bar or letter' }).click();
  await page.getByRole('button', { name: 'Go to letter A, page 1' }).click();
  await onPage(page, '1');
  await expect(title(page)).toHaveText('Fix a bad page turn');
  await expect(card(page)).toContainText('The last line of this page runs straight into the turn');

  await boxLastLine(page);
  await expect(title(page)).toHaveText('Now turn the page');
  await expect(page.locator('.palette')).toHaveCount(0);
  await turn(page, 'ArrowRight', '2');
  await expect(strip(page)).toHaveCount(1);
  await expect(title(page)).toHaveText('Flag a spot to practise');
  // The card has moved down, off the bars that were brought forward, and a message does not land on either.
  const [low, bars] = [(await card(page).boundingBox())!, (await strip(page).boundingBox())!];
  expect(low.y).toBeGreaterThan(bars.y + bars.height);

  await hold(page, [400, 500]);
  await expect(title(page)).toHaveText('That is the tour');
  const said = (await toast(page).locator('span').boundingBox())!;
  expect(said.y + said.height).toBeLessThanOrEqual(low.y);
  expect(said.y).toBeGreaterThan(bars.y + bars.height);
  expect((await storedScore(page)).flags).toHaveLength(1);

  await card(page).getByRole('button', { name: 'Finish' }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator('.gesture-hint')).toHaveCount(0);
});

test('with a stylus and fingers: the pen draws at once, two fingers undo, a held finger flags', async ({ page, cdp }) => {
  await start(page);
  await page.touchscreen.tap(790, 600);
  await expect(title(page)).toHaveText('Mark something');
  await penStroke(cdp, circle(400, 500, 40, 30));
  await expect(title(page)).toHaveText('Now take it back');
  await expect(card(page)).toContainText('two fingers');
  // A touch right after the pen is taken for the hand that holds it.
  await page.waitForTimeout(700);
  await tapWith(cdp, [[300, 800], [380, 800]]);
  await expect(title(page)).toHaveText('Go to letter A');
  await page.keyboard.press('g');
  await page.getByPlaceholder('Bar, letter').fill('a');
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveText('Fix a bad page turn');
  await boxLastLine(page);
  await page.touchscreen.tap(790, 600);
  await expect(title(page)).toHaveText('Flag a spot to practise');
  await pressAndHold(page, cdp, [400, 500]);
  await expect(title(page)).toHaveText('That is the tour');
});

test('ending the tour, or leaving the sample, puts the card away', async ({ page }) => {
  await start(page);
  await card(page).getByRole('button', { name: 'End tour' }).click();
  await expect(card(page)).toHaveCount(0);
  // The sample stays open to try things on.
  await expect(page.locator('.tab.is-active')).toHaveText('A sample for the stand');

  await page.keyboard.press('?');
  await page.getByRole('button', { name: 'Take the tour' }).click();
  await expect(title(page)).toHaveText('Turn the page');
  await expect(page.getByRole('complementary', { name: 'Tips' })).toHaveCount(0);
  await showBars(page);
  await page.locator('.tab').getByRole('button', { name: /^Close/ }).click();
  await expect(card(page)).toHaveCount(0);
});

test('the tour starts from Tips with music of your own open, and locking ends it', async ({ page }) => {
  await openScore(page);
  await turn(page, 'ArrowRight', '2');
  await page.keyboard.press('?');
  await page.getByRole('button', { name: 'Take the tour' }).click();
  await expect(title(page)).toHaveText('Turn the page');
  await expect(page.locator('.tab')).toHaveCount(2);
  await expect(page.locator('.tab.is-active')).toHaveText('A sample for the stand');
  await onPage(page, '1');
  await page.getByRole('button', { name: /^Performance lock/ }).dispatchEvent('pointerdown');
  await expect(page.locator('.lock-badge')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test('no hint speaks during the tour', async ({ page }) => {
  await start(page);
  await page.mouse.click(790, 600);
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  // Two taps on the button would bring up the hint about undoing with two fingers.
  for (const y of [500, 600]) {
    await annotate(page).click();
    await drag(page, [300, y], [420, y + 60]);
    await undo.click();
    await expect(title(page)).toHaveText('Go to letter A');
  }
  // Longer than the hint waits for a quiet moment.
  await page.waitForTimeout(2600);
  await expect(page.locator('.toast', { hasText: HINTS.undo.text })).toHaveCount(0);
  await expect(title(page)).toHaveText('Go to letter A');
});

test('the sample comes with its letters and bars marked, also without the tour', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Try a sample score' }).click();
  await ready(page);
  await page.locator('.gesture-hint button').click();
  await expect(card(page)).toHaveCount(0);
  expect((await storedScore(page)).places?.map((p) => p.label).sort()).toEqual(['1', '17', '29', '49', '65', '81', 'A', 'B', 'C', 'D', 'E']);
  await page.keyboard.press('g');
  await page.getByRole('button', { name: 'Go to letter D, page 3' }).click();
  await onPage(page, '3');
  // A bar between two marked ones is worked out.
  await page.keyboard.press('g');
  await page.getByPlaceholder('Bar, letter').fill('40');
  await page.keyboard.press('Enter');
  await onPage(page, '2');
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });

  test('the card fits, says where Go to is there, and the menus open over it', async ({ page }) => {
    await start(page);
    const box = (await card(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
    await page.mouse.click(370, 400);
    await annotate(page).click();
    await drag(page, [150, 400], [240, 440]);
    await page.keyboard.press('Control+z');
    await expect(card(page)).toContainText('at the top, then Go to a bar or letter, then A');
    await page.getByRole('button', { name: 'View options and export' }).click();
    await page.getByRole('menuitem', { name: 'Go to a bar or letter' }).click();
    await page.getByRole('button', { name: 'Go to letter A, page 1' }).click();
    await expect(title(page)).toHaveText('Fix a bad page turn');
    await boxLastLine(page);
    await expect(title(page)).toHaveText('Now turn the page');
  });
});

test.describe('with two pages side by side', () => {
  test.use({ viewport: LANDSCAPE });

  test('the bars to bring forward are those of the right-hand page', async ({ page }) => {
    await start(page);
    await page.keyboard.press('ArrowRight');
    await annotate(page).click();
    await drag(page, [300, 400], [420, 460]);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('g');
    await page.getByRole('button', { name: 'Go to letter A, page 1' }).click();
    await expect(card(page)).toContainText('the last line of the right-hand page');
    await boxLastLine(page);
    await expect(title(page)).toHaveText('Now turn the page');
    await page.keyboard.press('ArrowRight');
    await expect(strip(page)).toHaveCount(1);
    await expect(title(page)).toHaveText('Flag a spot to practise');
  });
});

test('in the scrolling layout the tour leaves out the page turn it cannot show', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Try a sample score' }).click();
  await ready(page);
  await page.locator('.gesture-hint button').click();
  await chooseSetting(page, 'Layout', 'Scroll');
  await page.keyboard.press('?');
  await page.getByRole('button', { name: 'Take the tour' }).click();
  await expect(title(page)).toHaveText('Move through the score');
  expect(await step(page)).toBe('Step 1 of 4');
  await page.keyboard.press('End');
  await expect(title(page)).toHaveText('Mark something');
  await annotate(page).click();
  await drag(page, [300, 500], [420, 560]);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('g');
  await page.getByRole('button', { name: /^Go to letter A/ }).click();
  await expect(title(page)).toHaveText('Flag a spot to practise');
  expect(await step(page)).toBe('Step 4 of 4');
});
