import type { Page } from '@playwright/test';
import { OFFER_MS, STRAY_MS } from '../../src/turning';
import { addPdfs, chooseSetting, expect, onPage, ready, scan, showBars, test, toast, toggleSetting, turn } from './helpers';

test.use({ strictConsole: true });

const tab = (page: Page) => page.locator('.tab.is-active');
const END = 'End of Brahms. Turn again for Dvořák.';
const START = 'Start of Dvořák. Turn back again for Brahms.';
/** The right-hand edge of the page, where a finger turns on. */
const tapOn = (page: Page) => page.touchscreen.tap(780, 600);
/** Long enough after a turn for the next one to be meant, as far as the app's clock goes. */
const wait = (page: Page) => page.clock.runFor(STRAY_MS + 100);

/** Three scores, each in a tab: two of two pages and one of a single page. The first is on screen at its last page. */
test.beforeEach(async ({ page }) => {
  await page.clock.install();
  await page.goto('./');
  await addPdfs(page, [await scan('Brahms'), await scan('Dvořák'), await scan('Elgar', 1)]);
  await ready(page);
  await page.locator('.gesture-hint button').click();
  await expect(page.locator('.gesture-hint')).toHaveCount(0);
  await expect(page.locator('.tab')).toHaveText(['Brahms', 'Dvořák', 'Elgar']);
  await expect(tab(page)).toHaveText('Brahms');
  await turn(page, 'ArrowRight', '2');
});

test('the first turn past the last page says what comes next, and the second goes there', async ({ page }) => {
  await tapOn(page);
  await expect(toast(page)).toHaveText(END);
  await expect(toast(page).locator('span')).toBeInViewport({ ratio: 1 });
  await expect(tab(page)).toHaveText('Brahms');
  await onPage(page, '2');
  await wait(page);
  await tapOn(page);
  await expect(tab(page)).toHaveText('Dvořák');
  await onPage(page, '1');
  await expect(toast(page)).toHaveText('Dvořák');
});

test('a second tap straight after the first is the same tap landing twice, and stays in the piece', async ({ page }) => {
  // Time stands still from here, so that the taps are exactly as far apart as said.
  await page.clock.pauseAt(Date.now() + 60_000);
  await tapOn(page);
  await expect(toast(page)).toHaveText(END);
  await page.clock.runFor(STRAY_MS - 50);
  await tapOn(page);
  await expect(toast(page)).toHaveText(END);
  await expect(tab(page)).toHaveText('Brahms');
  // A moment later the same tap is an answer. Had the tap before it moved on, this one would turn to page 2 of the next score.
  await page.clock.runFor(100);
  await tapOn(page);
  await expect(tab(page)).toHaveText('Dvořák');
  await page.clock.resume();
  await onPage(page, '1');
});

test('a key or pedal kept down stops at the end of the piece', async ({ page }) => {
  await page.keyboard.down('ArrowRight');
  await expect(toast(page)).toHaveText(END);
  // Kept down, the key repeats: long after the first turn, those are still not a second one.
  for (let n = 0; n < 3; n++) {
    await wait(page);
    await page.keyboard.down('ArrowRight');
  }
  await expect(tab(page)).toHaveText('Brahms');
  await onPage(page, '2');
  await page.keyboard.up('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(tab(page)).toHaveText('Dvořák');
});

test('the offer to carry on runs out, and the next turn says it again', async ({ page }) => {
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.keyboard.press('ArrowRight');
  await expect(toast(page)).toHaveText(END);
  // The message stays for as long as the next turn would move on.
  await page.clock.runFor(OFFER_MS - 500);
  await expect(toast(page)).toHaveText(END);
  await page.clock.runFor(600);
  await expect(toast(page)).toBeEmpty();
  await page.keyboard.press('ArrowRight');
  await expect(toast(page)).toHaveText(END);
  await expect(tab(page)).toHaveText('Brahms');
  await page.clock.runFor(STRAY_MS + 100);
  await page.keyboard.press('ArrowRight');
  await expect(tab(page)).toHaveText('Dvořák');
});

test('turning back takes the offer away, with its message', async ({ page }) => {
  await page.keyboard.press('ArrowRight');
  await expect(toast(page)).toHaveText(END);
  await wait(page);
  await turn(page, 'ArrowLeft', '1');
  await expect(toast(page)).toBeEmpty();
  await turn(page, 'ArrowRight', '2');
  await wait(page);
  // Back at the last page, a turn past it is a first one again.
  await page.keyboard.press('ArrowRight');
  await expect(toast(page)).toHaveText(END);
  await expect(tab(page)).toHaveText('Brahms');
  await onPage(page, '2');
});

test('going to another tab and back takes the offer away', async ({ page }) => {
  await page.keyboard.press('ArrowRight');
  await expect(toast(page)).toHaveText(END);
  await page.keyboard.press(']');
  await expect(tab(page)).toHaveText('Dvořák');
  await expect(toast(page)).toBeEmpty();
  await page.keyboard.press('[');
  await expect(tab(page)).toHaveText('Brahms');
  await onPage(page, '2');
  await wait(page);
  await page.keyboard.press('ArrowRight');
  await expect(toast(page)).toHaveText(END);
  await expect(tab(page)).toHaveText('Brahms');
});

test('it works the same backwards from the first page, and lands on the last page of the score before', async ({ page }) => {
  await page.keyboard.press(']');
  await expect(tab(page)).toHaveText('Dvořák');
  await onPage(page, '1');
  await page.touchscreen.tap(40, 600);
  await expect(toast(page)).toHaveText(START);
  await expect(tab(page)).toHaveText('Dvořák');
  await onPage(page, '1');
  await wait(page);
  await page.touchscreen.tap(40, 600);
  await expect(tab(page)).toHaveText('Brahms');
  await onPage(page, '2');
  await expect(toast(page)).toHaveText('Brahms');
});

test('a turn the other way is no answer to the offer, in a score of one page', async ({ page }) => {
  await page.keyboard.press(']');
  await page.keyboard.press(']');
  await expect(tab(page)).toHaveText('Elgar');
  await onPage(page, '1');
  // Elgar is the last tab: there is nothing beyond it, so nothing is said.
  await page.keyboard.press('ArrowRight');
  await expect(toast(page)).toBeEmpty();
  await page.keyboard.press('ArrowLeft');
  await expect(toast(page)).toHaveText('Start of Elgar. Turn back again for Dvořák.');
  await wait(page);
  await page.keyboard.press('ArrowRight');
  await expect(toast(page)).toBeEmpty();
  await wait(page);
  await page.keyboard.press('ArrowLeft');
  await expect(toast(page)).toHaveText('Start of Elgar. Turn back again for Dvořák.');
  await expect(tab(page)).toHaveText('Elgar');
});

test('with no tab beyond, or with carrying on switched off, a turn past the end does nothing', async ({ page }) => {
  // Before the first tab there is none.
  await turn(page, 'ArrowLeft', '1');
  await page.keyboard.press('ArrowLeft');
  await wait(page);
  await page.keyboard.press('ArrowLeft');
  await expect(toast(page)).toBeEmpty();
  await expect(tab(page)).toHaveText('Brahms');
  await onPage(page, '1');
  await toggleSetting(page, 'Carry on into the next tab');
  await turn(page, 'ArrowRight', '2');
  await page.keyboard.press('ArrowRight');
  await wait(page);
  await page.keyboard.press('ArrowRight');
  await expect(toast(page)).toBeEmpty();
  await expect(tab(page)).toHaveText('Brahms');
  await onPage(page, '2');
});

test('locked for a performance, the message shows and the second turn moves on', async ({ page }) => {
  await showBars(page);
  await page.getByRole('button', { name: /Performance lock/ }).hover();
  await page.mouse.down();
  await page.clock.runFor(750);
  await expect(page.locator('.app.is-locked')).toHaveCount(1);
  await page.mouse.up();
  await expect(toast(page)).toContainText('Locked');
  await tapOn(page);
  await expect(toast(page)).toHaveText(END);
  await expect(toast(page).locator('span')).toBeVisible();
  await expect(toast(page).locator('span')).toBeInViewport({ ratio: 1 });
  await onPage(page, '2');
  await wait(page);
  await tapOn(page);
  await onPage(page, '1');
  await expect(toast(page)).toHaveText('Dvořák');
  await expect(page.locator('.app.is-locked')).toHaveCount(1);
});

test('in the scrolling layout, the first turn at the foot of the score says what comes next too', async ({ page }) => {
  await chooseSetting(page, 'Layout', 'Scroll');
  await expect(page.locator('.scroller .sheet[data-state="ready"]').first()).toBeVisible();
  // Turn on until the foot of the last page is reached: from there a turn can only lead on.
  await expect(async () => {
    await page.keyboard.press('ArrowRight');
    await expect(toast(page)).toHaveText(END, { timeout: 500 });
  }).toPass();
  await expect(tab(page)).toHaveText('Brahms');
  await wait(page);
  await page.keyboard.press('ArrowRight');
  await expect(tab(page)).toHaveText('Dvořák');
  await expect(toast(page)).toHaveText('Dvořák');
});
