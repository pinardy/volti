import type { Page } from '@playwright/test';
import { addPdfs, chooseSetting, drag, expect, LANDSCAPE, onPage, openMenu, openScore, pagesShown, PHONE, ready, scan, showBars, stopAnnotating, storedScore, take, test, toast, toggleSetting, turn, type Point } from './helpers';

const panel = (page: Page) => page.getByRole('dialog', { name: /^Play order of/ });
const words = (page: Page) => panel(page).locator('.order-words');
const thumbs = (page: Page) => panel(page).locator('.order-grid .thumb');
const tools = (page: Page) => panel(page).getByRole('toolbar', { name: 'Change the play order' });
/** The page number in the bottom bar, with which time through it is. */
const pageCount = (page: Page) => page.locator('.bottombar .page-count');
const strips = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.stage .carried .sheet')].map((s) => s.dataset.page));
/** The right-hand and left-hand edges of the page, where a finger turns on and back. */
const tapOn = (page: Page) => page.touchscreen.tap(780, 600);
const tapBack = (page: Page) => page.touchscreen.tap(40, 600);

/** Open the panel from the menu. On a phone it is a level further in. */
async function openOrder(page: Page) {
  await openMenu(page);
  const menu = page.getByRole('menu', { name: 'View options and export' });
  const item = menu.getByRole('menuitem', { name: /^Play order/ });
  if (!(await item.isVisible())) await menu.getByRole('menuitem', { name: 'More settings' }).click();
  await item.click();
  await expect(panel(page)).toBeVisible();
}
async function closeOrder(page: Page) {
  await panel(page).getByRole('button', { name: 'Close play order' }).click();
  await expect(panel(page)).toHaveCount(0);
}
/** Say which pages are played again, and after which if that is not straight after the last of them. */
async function repeat(page: Page, first: number, last: number, after?: string) {
  await panel(page).getByLabel('First page of the repeat').selectOption(String(first));
  await panel(page).getByLabel('Last page of the repeat').selectOption(String(last));
  if (after) await panel(page).getByLabel('Where it is played again').selectOption({ label: after });
  await panel(page).getByRole('button', { name: 'Add repeat' }).click();
}
/** Pages 3 to 5 twice: 1 2 3 4 5 3 4 5 6 and on. */
async function repeatThreeToFive(page: Page, rest = '6–24') {
  await openOrder(page);
  await repeat(page, 3, 5);
  await expect(words(page)).toHaveText(`Pages 1–5, back to 3–5, then ${rest}.`);
  await closeOrder(page);
}
/** Take the tool that boxes bars to bring them forward, and wait until the page is free to draw on. */
async function takeTurnEarly(page: Page) {
  await take(page, 'p');
  await page.getByRole('button', { name: 'More tools and palette options' }).click();
  await page.locator('.tool-tile', { hasText: 'Turn early' }).click();
  await expect(page.locator('.palette-menu')).toHaveCount(0);
  await expect(page.locator('.annotate-hint')).toContainText('Find a rest');
}
/** A quick stroke across the page. In few steps: one that takes long is no swipe, and the machine may be busy. */
async function swipe(page: Page, from: Point, to: Point) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 2 });
  await page.mouse.up();
}
/** Press a key for each page in turn. */
async function through(page: Page, key: string, pages: string[]) {
  for (const shown of pages) await turn(page, key, shown);
}

test.describe('one page at a time', () => {
  test.beforeEach(({ page }) => openScore(page));

  test('a repeat is set up by saying which pages come again, and is told in words', async ({ page }) => {
    await openOrder(page);
    await expect(words(page)).toHaveText('Pages 1–24, as in the PDF.');
    await expect(thumbs(page)).toHaveCount(24);
    await expect(panel(page)).toContainText('In the Scroll layout the pages stay in the order of the PDF.');
    await expect(tools(page).getByRole('button', { name: 'Back to the order of the PDF' })).toBeDisabled();

    await repeat(page, 3, 5);
    await expect(words(page)).toHaveText('Pages 1–5, back to 3–5, then 6–24.');
    await expect(thumbs(page)).toHaveCount(27);
    await expect(thumbs(page).nth(5)).toHaveAccessibleName('Page 3, 2nd time');
    await expect(thumbs(page).nth(2)).toHaveAccessibleName('Page 3, 1st time');
    await expect(thumbs(page).nth(8)).toHaveAccessibleName('Page 6');
    await expect(thumbs(page).nth(5).locator('.thumb-label')).toHaveText('32nd time');
    // What was added is selected, and where the music goes back is marked.
    await expect(thumbs(page).nth(5)).toHaveAttribute('aria-pressed', 'true');
    await expect(panel(page).locator('.thumb.goes-back')).toHaveCount(1);
    await expect.poll(async () => (await storedScore(page)).playOrder).toEqual([1, 2, 3, 4, 5, 3, 4, 5, ...Array.from({ length: 19 }, (_, i) => i + 6)]);
    await expect(thumbs(page).nth(7).locator('img')).toBeVisible();

    // The menu says what is set.
    await closeOrder(page);
    await openMenu(page);
    await expect(page.getByRole('menuitem', { name: /^Play order/ })).toContainText('Pages 1–5, back to 3–5, then 6–24');
  });

  test('the keys turn through the repeat, forwards and back, and the page number says which time it is', async ({ page }) => {
    await repeatThreeToFive(page);
    await showBars(page);
    await expect(pageCount(page)).toHaveText('1 of 24');
    await toggleSetting(page, 'Hide the bars when you turn');
    await through(page, 'ArrowRight', ['2', '3']);
    await expect(pageCount(page)).toHaveText('3 of 241st time');
    await expect(pageCount(page)).toHaveAccessibleName('Page 3 of 24, 1st time. Show all pages');
    await through(page, 'ArrowRight', ['4', '5']);
    await expect(pageCount(page)).toHaveText('5 of 241st time');
    // The repeat: a turn like any other, with nothing to go back from.
    await turn(page, 'ArrowRight', '3');
    await expect(pageCount(page)).toHaveText('3 of 242nd time');
    await expect(page.locator('.way-back')).toHaveCount(0);
    await expect(toast(page)).toBeEmpty();
    await through(page, 'PageDown', ['4', '5', '6']);
    await expect(pageCount(page)).toHaveText('6 of 24');
    await turn(page, 'ArrowRight', '7');
    // And back the way it came.
    await through(page, 'ArrowLeft', ['6', '5', '4', '3']);
    await expect(pageCount(page)).toHaveText('3 of 242nd time');
    await turn(page, 'ArrowLeft', '5');
    await expect(pageCount(page)).toHaveText('5 of 241st time');
    await through(page, 'PageUp', ['4', '3', '2', '1']);
  });

  test('taps, swipes and the buttons of the bar turn through it too, and the page says which time as it turns', async ({ page }) => {
    await repeatThreeToFive(page);
    for (const shown of ['2', '3', '4', '5']) {
      await tapOn(page);
      await onPage(page, shown);
    }
    await tapOn(page);
    await onPage(page, '3');
    // The bars are hidden while playing: the page number shows for a moment.
    await expect(page.locator('.page-flash')).toHaveText('3 / 242nd time');
    await tapBack(page);
    await onPage(page, '5');
    await expect(page.locator('.page-flash')).toHaveText('5 / 241st time');
    await tapOn(page);
    await onPage(page, '3');
    // A swipe to the left turns on, and one to the right turns back.
    await swipe(page, [600, 600], [300, 610]);
    await onPage(page, '4');
    await swipe(page, [300, 600], [600, 610]);
    await onPage(page, '3');
    await showBars(page);
    await page.getByRole('button', { name: 'Previous page' }).click();
    await onPage(page, '5');
    await page.getByRole('button', { name: 'Next page' }).click();
    await onPage(page, '3');
    await expect(pageCount(page)).toHaveText('3 of 242nd time');
  });

  test('with the performance lock on, the turns go through the repeat as well', async ({ page }) => {
    await repeatThreeToFive(page);
    await through(page, 'ArrowRight', ['2', '3', '4', '5']);
    await showBars(page);
    await page.locator('.lock-btn').dispatchEvent('pointerdown');
    await expect(page.locator('.lock-badge')).toBeVisible();
    await turn(page, 'ArrowRight', '3');
    await tapOn(page);
    await onPage(page, '4');
    await tapBack(page);
    await onPage(page, '3');
    await turn(page, 'ArrowLeft', '5');
  });

  test('half-page turns show the top of the next page in the order', async ({ page }) => {
    await repeatThreeToFive(page);
    await toggleSetting(page, 'Half-page turns');
    await through(page, 'ArrowRight', ['1,2', '2', '2,3', '3', '3,4', '4', '4,5', '5', '5,3', '3', '3,4', '4', '4,5', '5', '5,6', '6']);
    await through(page, 'ArrowLeft', ['5,6', '5', '4,5', '4', '3,4', '3', '5,3', '5', '4,5']);
  });

  test('a cut page in the order is passed over each time it comes', async ({ page }) => {
    await repeatThreeToFive(page);
    await through(page, 'ArrowRight', ['2', '3', '4']);
    await take(page, 'c');
    await page.getByRole('button', { name: 'Cut all of page 4' }).click();
    await stopAnnotating(page);
    await turn(page, 'ArrowLeft', '3');
    await through(page, 'ArrowRight', ['5', '3', '5', '6']);
    await through(page, 'ArrowLeft', ['5', '3', '5', '3', '2']);
    // The panel shows it as cut, both times.
    await openOrder(page);
    await expect(panel(page).locator('.thumb.is-dim .thumb-label')).toHaveText(['4Cut', '4Cut']);
  });

  test('bars brought forward show at the top of the page that is played next', async ({ page }) => {
    const LAST: [Point, Point] = [[60, 1010], [760, 1120]];
    await repeatThreeToFive(page);
    await through(page, 'ArrowRight', ['2', '3']);
    // The first time, page 3 comes after page 2, which has no bars boxed.
    expect(await strips(page)).toEqual([]);
    await through(page, 'ArrowRight', ['4', '5']);
    await takeTurnEarly(page);
    await drag(page, ...LAST);
    await expect(toast(page)).toHaveText('These bars now also show at the top of pages 3 and 6, whichever comes next. Turn before you reach them.');
    await stopAnnotating(page);
    // After page 5 comes page 3 again, with the last bars of page 5 above it.
    await turn(page, 'ArrowRight', '3');
    await expect.poll(() => strips(page)).toEqual(['5']);
    await turn(page, 'ArrowRight', '4');
    expect(await strips(page)).toEqual([]);
    // The second time, page 5 leads on to page 6, which has them as well.
    await through(page, 'ArrowRight', ['5', '6']);
    await expect.poll(() => strips(page)).toEqual(['5']);
    // Going back to the first time through, page 3 has none again.
    await through(page, 'ArrowLeft', ['5', '4', '3']);
    await expect.poll(() => strips(page)).toEqual(['5']);
    await through(page, 'ArrowLeft', ['5', '4', '3']);
    await expect.poll(() => strips(page)).toEqual([]);
  });

  test('going to a page another way stays in the time through that the reader is in, and the way back knows which it was', async ({ page }) => {
    await repeatThreeToFive(page);
    // In the second time through, at page 4.
    await through(page, 'ArrowRight', ['2', '3', '4', '5', '3', '4']);
    await showBars(page);
    await expect(pageCount(page)).toHaveText('4 of 242nd time');
    // The page overview shows the pages of the PDF, once each.
    await pageCount(page).click();
    await expect(page.locator('.overview .thumb')).toHaveCount(24);
    await page.locator('.overview .thumb').nth(4).click();
    await onPage(page, '5');
    await expect(pageCount(page)).toHaveText('5 of 242nd time');
    // Two turns on, the way back from that is over.
    await through(page, 'ArrowRight', ['6', '7']);
    await expect(page.locator('.way-back')).toHaveCount(0);
    // From page 7 back to page 3 by its number: the nearer time is the second.
    await page.keyboard.press('g');
    await page.getByLabel('Bar, letter or page').fill('page 3');
    await page.keyboard.press('Enter');
    await onPage(page, '3');
    await showBars(page);
    await expect(pageCount(page)).toHaveText('3 of 242nd time');
    // The way back leads to where the reader was.
    await page.locator('.way-back').click();
    await onPage(page, '7');
    // Home is the start of the piece, End its end, and from the start page 3 is the first time.
    await turn(page, 'Home', '1');
    await through(page, 'ArrowRight', ['2', '3']);
    await showBars(page);
    await expect(pageCount(page)).toHaveText('3 of 241st time');
    await turn(page, 'End', '24');
    await page.locator('.way-back').click();
    await onPage(page, '3');
    await showBars(page);
    await expect(pageCount(page)).toHaveText('3 of 241st time');
    await turn(page, 'ArrowLeft', '2');
  });

  test('one time that a page is played can be taken out, moved, and put back', async ({ page }) => {
    await openOrder(page);
    await repeat(page, 3, 5);
    // Take out the second time of page 5: back to 3 and 4 only.
    await thumbs(page).nth(7).click();
    await expect(tools(page)).toContainText('Selected: page 5 (2nd time)');
    await tools(page).getByRole('button', { name: 'Remove' }).click();
    await expect(words(page)).toHaveText('Pages 1–5, back to 3–4, then 6–24.');
    await expect(thumbs(page)).toHaveCount(26);
    // Move the second page 3 one place later, and back again.
    await thumbs(page).nth(5).click();
    await tools(page).getByRole('button', { name: 'Later' }).click();
    await expect(words(page)).toHaveText('Pages 1–5, back to 4, back to 3, then 6–24.');
    await tools(page).getByRole('button', { name: 'Earlier' }).click();
    await expect(words(page)).toHaveText('Pages 1–5, back to 3–4, then 6–24.');
    // Each change can be taken back.
    await tools(page).getByRole('button', { name: 'Undo' }).click();
    await tools(page).getByRole('button', { name: 'Undo' }).click();
    await tools(page).getByRole('button', { name: 'Undo' }).click();
    await expect(words(page)).toHaveText('Pages 1–5, back to 3–5, then 6–24.');
    // A page that is left out is named, and is put back as a repeat of itself.
    await thumbs(page).nth(8).click();
    await tools(page).getByRole('button', { name: 'Remove' }).click();
    await expect(panel(page)).toContainText('Not played: page 6.');
    await repeat(page, 6, 6);
    await expect(panel(page)).not.toContainText('Not played');
    await expect(words(page)).toHaveText('Pages 1–5, back to 3–5, then 6–24.');
    // And all of it is undone at once.
    await tools(page).getByRole('button', { name: 'Back to the order of the PDF' }).click();
    await expect(words(page)).toHaveText('Pages 1–24, as in the PDF.');
    await expect(thumbs(page)).toHaveCount(24);
    await expect.poll(async () => (await storedScore(page)).playOrder).toBeUndefined();
    await closeOrder(page);
    await through(page, 'ArrowRight', ['2', '3', '4', '5', '6']);
  });

  test('a page is dragged to another place in the order', async ({ page }) => {
    await openOrder(page);
    const from = (await thumbs(page).nth(0).boundingBox())!;
    const to = (await thumbs(page).nth(2).boundingBox())!;
    await drag(page, [from.x + from.width / 2, from.y + from.height / 2], [to.x + to.width / 2 + 10, to.y + to.height / 2]);
    await expect(words(page)).toHaveText('Pages 2–3, back to 1, then 4–24.');
    await expect.poll(async () => (await storedScore(page)).playOrder?.slice(0, 4)).toEqual([2, 3, 1, 4]);
    await closeOrder(page);
    // Page 1, which is on screen, is the third page played now. The piece starts on page 2, and Home goes there.
    await turn(page, 'ArrowRight', '4');
    await turn(page, 'Home', '2');
    await page.keyboard.press('ArrowLeft');
    await onPage(page, '2');
    await through(page, 'ArrowRight', ['3', '1', '4']);
  });

  test('a repeat can go anywhere: back to the sign, then on to the coda', async ({ page }) => {
    await openOrder(page);
    // Pages 3 and 4 again after page 6, as for a D.S., then on from page 7.
    await repeat(page, 3, 4, 'page 6');
    await expect(words(page)).toHaveText('Pages 1–6, back to 3–4, then 7–24.');
    await closeOrder(page);
    await through(page, 'ArrowRight', ['2', '3', '4', '5', '6', '3', '4', '7', '8']);
  });

  test('a reload keeps the order, and which time through the page it was', async ({ page }) => {
    await repeatThreeToFive(page);
    await through(page, 'ArrowRight', ['2', '3', '4', '5', '3', '4']);
    await page.reload();
    await ready(page);
    await onPage(page, '4');
    await showBars(page);
    await expect(pageCount(page)).toHaveText('4 of 242nd time');
    await through(page, 'ArrowRight', ['5', '6']);
    await through(page, 'ArrowLeft', ['5', '4', '3', '5']);
  });

  test('another window follows', async ({ page, pageErrors }) => {
    const other = await page.context().newPage();
    other.on('pageerror', (e) => pageErrors.push(e.message));
    await other.goto('./');
    await ready(other);
    await through(other, 'ArrowRight', ['2', '3', '4', '5']);
    await repeatThreeToFive(page);
    // Set while the other window was at page 5: its next turn is the repeat.
    await expect.poll(() => other.evaluate(() => document.querySelector('.bottombar .page-count')?.textContent)).toBe('5 of 241st time');
    await through(other, 'ArrowRight', ['3', '4', '5', '6']);
    // And the panel, open there, shows what is changed here.
    await openOrder(other);
    await expect(words(other)).toHaveText('Pages 1–5, back to 3–5, then 6–24.');
    await openOrder(page);
    await tools(page).getByRole('button', { name: 'Back to the order of the PDF' }).click();
    await expect(words(other)).toHaveText('Pages 1–24, as in the PDF.');
    await expect(thumbs(other)).toHaveCount(24);
  });

  test('the scrolling layout keeps the order of the PDF', async ({ page }) => {
    await repeatThreeToFive(page);
    await chooseSetting(page, 'Layout', 'Scroll');
    await showBars(page);
    await expect(pageCount(page)).toHaveText('1 of 24');
    await openOrder(page);
    await expect(panel(page)).toContainText('In the Scroll layout the pages stay in the order of the PDF.');
    await closeOrder(page);
    // Page 3 is one page there, with no first or second time.
    await page.keyboard.press('g');
    await page.getByLabel('Bar, letter or page').fill('page 3');
    await page.keyboard.press('Enter');
    await showBars(page);
    await expect(pageCount(page)).toHaveText('3 of 24');
    await page.keyboard.press('Home');
    await expect(pageCount(page)).toHaveText('1 of 24');
    // Back with pages to turn, the order is there as it was.
    await chooseSetting(page, 'Layout', 'Turn pages');
    await onPage(page, '1');
    await through(page, 'ArrowRight', ['2', '3', '4', '5', '3']);
  });

  test('Back closes the panel, and it opens from the page overview too', async ({ page }) => {
    await showBars(page);
    await pageCount(page).click();
    await page.locator('.overview').getByRole('button', { name: 'Play order' }).click();
    await expect(panel(page)).toBeVisible();
    await expect.poll(() => page.evaluate(() => (history.state as { volti?: number } | null)?.volti ?? 0)).toBe(1);
    await page.evaluate(() => history.back());
    await expect(panel(page)).toHaveCount(0);
    await onPage(page, '1');
  });

  test('a backup keeps the play order, and restoring brings it back', async ({ page }) => {
    await repeatThreeToFive(page);
    await showBars(page);
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await page.getByText('Backup', { exact: true }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /Back up library/ }).click();
    const file = await (await download).path();
    await page.getByRole('button', { name: 'Close library' }).click();
    await openOrder(page);
    await tools(page).getByRole('button', { name: 'Back to the order of the PDF' }).click();
    await closeOrder(page);
    await expect.poll(async () => (await storedScore(page)).playOrder).toBeUndefined();

    await showBars(page);
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Restore from backup' }).click();
    await (await chooser).setFiles(file);
    await page.getByRole('button', { name: "Use the backup's" }).click();
    await expect(toast(page)).toContainText('Restored');
    await expect.poll(async () => (await storedScore(page)).playOrder?.slice(0, 9)).toEqual([1, 2, 3, 4, 5, 3, 4, 5, 6]);
    await page.getByRole('button', { name: 'Close library' }).click();
    await ready(page);
    await through(page, 'ArrowRight', ['2', '3', '4', '5', '3']);
  });
});

test.describe('two pages side by side', () => {
  test.use({ viewport: LANDSCAPE });
  test.beforeEach(({ page }) => openScore(page));

  test('the pairs stay those of the PDF, and a turn brings the pair with the next page to play', async ({ page }) => {
    await repeatThreeToFive(page);
    await toggleSetting(page, 'Hide the bars when you turn');
    await through(page, 'ArrowRight', ['3,4', '5,6']);
    await expect(pageCount(page)).toHaveText('5–6 of 241st time');
    // After page 5 the music goes back to page 3.
    await turn(page, 'ArrowRight', '3,4');
    await expect(pageCount(page)).toHaveText('3–4 of 242nd time');
    await turn(page, 'ArrowRight', '5,6');
    await expect(pageCount(page)).toHaveText('5–6 of 242nd time');
    await through(page, 'ArrowRight', ['7,8', '9,10']);
    await expect(pageCount(page)).toHaveText('9–10 of 24');
    await through(page, 'ArrowLeft', ['7,8', '5,6', '3,4']);
    await expect(pageCount(page)).toHaveText('3–4 of 242nd time');
    await through(page, 'ArrowLeft', ['5,6', '3,4']);
    await expect(pageCount(page)).toHaveText('3–4 of 241st time');
    await turn(page, 'ArrowLeft', '1,2');
  });

  test('taps turn the pairs through the repeat', async ({ page }) => {
    await repeatThreeToFive(page);
    for (const shown of ['3,4', '5,6', '3,4', '5,6', '7,8']) {
      await page.touchscreen.tap(1140, 400);
      await onPage(page, shown);
    }
    await page.touchscreen.tap(40, 400);
    await onPage(page, '5,6');
  });

  test('bars brought forward from the end of the repeat show above the page it goes back to', async ({ page }) => {
    await repeatThreeToFive(page);
    await through(page, 'ArrowRight', ['3,4', '5,6']);
    // Page 5 is the left one: box its last bars.
    await takeTurnEarly(page);
    const sheet = (await page.locator('.stage .sheet[data-page="5"]').boundingBox())!;
    await drag(page, [sheet.x + 40, sheet.y + sheet.height - 130], [sheet.x + sheet.width - 40, sheet.y + sheet.height - 40]);
    await expect(toast(page)).toContainText('pages 3 and 6');
    await stopAnnotating(page);
    // The page beside it is not the only one that comes next, so the place to turn is marked.
    await expect(page.locator('.stage .sheet[data-page="5"] .carry-turn')).toBeVisible();
    await turn(page, 'ArrowRight', '3,4');
    await expect.poll(() => strips(page)).toEqual(['5']);
    expect(await page.locator('.stage .carried').evaluate((el) => el.closest('.leaf')?.querySelector<HTMLElement>('.leaf-page .sheet')?.dataset.page)).toBe('3');
  });

  test('turning the tablet upright keeps the place in the order', async ({ page }) => {
    await repeatThreeToFive(page);
    await through(page, 'ArrowRight', ['3,4', '5,6', '3,4']);
    await page.setViewportSize({ width: 820, height: 1180 });
    await onPage(page, '3');
    // One page at a time now, and still the second time through.
    await showBars(page);
    await expect(pageCount(page)).toHaveText('3 of 242nd time');
    await through(page, 'ArrowRight', ['4', '5', '6']);
  });
});

test.describe('where the piece ends', () => {
  test.use({ strictConsole: true });

  /** Two scores in two tabs. The first has four pages and is on screen. */
  test.beforeEach(async ({ page }) => {
    await page.goto('./');
    await addPdfs(page, [await scan('Brahms', 4), await scan('Dvořák')]);
    await ready(page);
    await page.locator('.gesture-hint button').click();
    await expect(page.locator('.gesture-hint')).toHaveCount(0);
    await expect(page.locator('.tab.is-active')).toHaveText('Brahms');
  });

  test('the end of the play order is the end of the piece, whichever page that is', async ({ page }) => {
    // Da capo al fine: all four pages, then the first two again.
    await openOrder(page);
    await repeat(page, 1, 2, 'page 4');
    await expect(words(page)).toHaveText('Pages 1–4, back to 1–2.');
    await closeOrder(page);
    await through(page, 'ArrowRight', ['2', '3', '4', '1', '2']);
    await page.keyboard.press('ArrowRight');
    await expect(toast(page)).toHaveText('End of Brahms. Turn again for Dvořák.');
    await onPage(page, '2');
    // Page 2 the first time is not the end.
    await through(page, 'ArrowLeft', ['1', '4', '3', '2']);
    await expect(toast(page)).toBeEmpty();
    await turn(page, 'ArrowRight', '3');
    // The start of the order is the start of the piece.
    await through(page, 'ArrowLeft', ['2', '1']);
    await page.keyboard.press('ArrowLeft');
    await onPage(page, '1');
    await expect(toast(page)).toBeEmpty();
  });

  test('the next piece is entered from its end at the last step of its order', async ({ page }) => {
    await openOrder(page);
    await repeat(page, 1, 2, 'page 4');
    await closeOrder(page);
    await page.locator('.tab', { hasText: 'Dvořák' }).getByRole('tab').click();
    await expect(page.locator('.tab.is-active')).toHaveText('Dvořák');
    await onPage(page, '1');
    await page.clock.install();
    await page.keyboard.press('ArrowLeft');
    await expect(toast(page)).toHaveText('Start of Dvořák. Turn back again for Brahms.');
    await page.clock.runFor(1000);
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.tab.is-active')).toHaveText('Brahms');
    // Page 2 the second time: before it comes page 1, and before that page 4.
    await onPage(page, '2');
    await through(page, 'ArrowLeft', ['1', '4']);
  });
});

test.describe('when the pages change', () => {
  /** A score of six pages, with pages 2 and 3 played twice. */
  test.beforeEach(async ({ page }) => {
    await openScore(page, await scan('Suite', 6));
    await openOrder(page);
    await repeat(page, 2, 3);
    await expect(words(page)).toHaveText('Pages 1–3, back to 2–3, then 4–6.');
    await closeOrder(page);
  });

  async function editPages(page: Page, thumb: number, button: string) {
    await showBars(page);
    await pageCount(page).click();
    await page.getByRole('button', { name: 'Edit pages' }).click();
    await page.locator('.overview .thumb').nth(thumb).click();
    await page.locator('.page-tools').getByRole('button', { name: button }).click();
    await page.getByRole('button', { name: 'Save pages' }).click();
    await expect(page.locator('.page-tools')).toHaveCount(0);
  }

  test('a page that is deleted leaves the order, and the others keep their places in it', async ({ page }) => {
    // Page 1 goes: what was 2 3 2 3 4 5 6 is 1 2 1 2 3 4 5.
    await editPages(page, 0, 'Delete');
    await expect(toast(page)).toHaveText('Pages saved.');
    expect((await storedScore(page)).playOrder).toEqual([1, 2, 1, 2, 3, 4, 5]);
    await page.keyboard.press('Escape');
    await onPage(page, '1');
    await through(page, 'ArrowRight', ['2', '1', '2', '3']);
    await openOrder(page);
    await expect(words(page)).toHaveText('Pages 1–2, back to 1–2, then 3–5.');
  });

  test('a page that is added has no place in the order, so it is given up, and that is said', async ({ page }) => {
    await editPages(page, 0, 'Blank page after');
    await expect(toast(page)).toHaveText('Pages saved. The play order no longer fits, so the pages are played in the order of the PDF again.');
    expect(await storedScore(page)).not.toHaveProperty('playOrder');
    await page.keyboard.press('Escape');
    await through(page, 'ArrowRight', ['2', '3', '4', '5']);
  });

  const library = (page: Page) => page.getByRole('complementary', { name: 'Library' });
  async function replaceWith(page: Page, pages: number) {
    await showBars(page);
    await page.getByRole('button', { name: 'Library', exact: true }).first().click();
    await library(page).getByRole('button', { name: 'More for Suite', exact: true }).click();
    await library(page).getByRole('menuitem', { name: /^Edit details/ }).click();
    const chooser = page.waitForEvent('filechooser');
    await library(page).getByRole('button', { name: 'Replace the PDF…' }).click();
    await (await chooser).setFiles(await scan('corrected', pages));
  }

  test('another PDF with as many pages keeps the order', async ({ page }) => {
    await replaceWith(page, 6);
    await expect(toast(page)).toContainText('PDF replaced. Your markings are where they were.');
    await expect(toast(page)).not.toContainText('play order');
    expect((await storedScore(page)).playOrder).toEqual([1, 2, 3, 2, 3, 4, 5, 6]);
    await library(page).getByRole('button', { name: 'Close library' }).click();
    await ready(page);
    await through(page, 'ArrowRight', ['2', '3', '2', '3', '4']);
  });

  test('another PDF with more pages gives the order up, says so before and after, and Undo brings it back', async ({ page }) => {
    await replaceWith(page, 8);
    const question = page.getByRole('alertdialog', { name: 'Replace the PDF' });
    await expect(question).toContainText('The new PDF has 8 pages and this score has 6. Markings stay on the same page numbers. The play order will not fit any more, so the pages will be played in the order of the PDF.');
    await question.getByRole('button', { name: 'Replace' }).click();
    await expect(toast(page)).toContainText('PDF replaced. It has 8 pages now, with your markings on the same page numbers. The play order no longer fits, so the pages are played in the order of the PDF again.');
    expect(await storedScore(page)).not.toHaveProperty('playOrder');
    await toast(page).getByRole('button', { name: 'Undo' }).click();
    await expect(toast(page)).toHaveText('The old PDF is back, with your markings as they were.');
    expect((await storedScore(page)).playOrder).toEqual([1, 2, 3, 2, 3, 4, 5, 6]);
  });

  test('another PDF with fewer pages keeps what is left of the order', async ({ page }) => {
    await replaceWith(page, 4);
    const question = page.getByRole('alertdialog', { name: 'Replace the PDF' });
    await expect(question).not.toContainText('play order');
    await question.getByRole('button', { name: 'Replace' }).click();
    await expect(toast(page)).toContainText('PDF replaced. It has 4 pages now');
    await expect(toast(page)).not.toContainText('play order');
    expect((await storedScore(page)).playOrder).toEqual([1, 2, 3, 2, 3, 4]);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });
  test.beforeEach(({ page }) => openScore(page));

  test('the panel fits, a repeat is set up, and the bars still have room', async ({ page }) => {
    await openOrder(page);
    await repeat(page, 3, 5);
    await expect(words(page)).toHaveText('Pages 1–5, back to 3–5, then 6–24.');
    await expect(panel(page).locator('.order-grid .thumb img').first()).toBeVisible();
    // Nothing runs off the side, and every control can be reached.
    const fit = await panel(page).evaluate((el) => {
      const controls = [...el.querySelectorAll<HTMLElement>('button, select')].filter((c) => !c.closest('.order-grid'));
      const off = controls.filter((c) => {
        const r = c.getBoundingClientRect();
        return r.left < 0 || r.right > innerWidth || r.height < 40;
      });
      return { wide: document.documentElement.scrollWidth - innerWidth, off: off.map((c) => c.textContent || c.getAttribute('aria-label')), grid: el.querySelector('.order-grid')!.getBoundingClientRect().height };
    });
    expect(fit.wide).toBe(0);
    expect(fit.off).toEqual([]);
    // Room is left for at least a row and a half of pages.
    expect(fit.grid).toBeGreaterThan(200);
    await closeOrder(page);

    await toggleSetting(page, 'Hide the bars when you turn');
    await through(page, 'ArrowRight', ['2', '3', '4', '5', '3']);
    await expect(pageCount(page)).toHaveText('3 of 242nd time');
    const cramped = await page.locator('.topbar .actions button, .bottombar button').evaluateAll((buttons) =>
      buttons
        .map((b) => ({ name: b.getAttribute('aria-label'), box: b.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && (box.left < -1 || box.right > innerWidth + 1 || box.width < 24))
        .map(({ name }) => name),
    );
    expect(cramped).toEqual([]);
    expect((await page.locator('.page-scrub').boundingBox())!.width).toBeGreaterThan(60);
    // Which time it is stays inside the button, under the page number.
    const [button, time] = await Promise.all([pageCount(page).boundingBox(), pageCount(page).locator('.page-time').boundingBox()]);
    expect(time!.y + time!.height).toBeLessThanOrEqual(button!.y + button!.height);
    expect(time!.x).toBeGreaterThanOrEqual(button!.x);
    expect(time!.x + time!.width).toBeLessThanOrEqual(button!.x + button!.width);
    expect(await pagesShown(page)).toBe('3');
  });
});
