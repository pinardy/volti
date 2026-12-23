import type { Locator, Page } from '@playwright/test';
import { chooseSetting, closeMenu, expect, LANDSCAPE, onPage, openMenu, openScore, PHONE, ready, test, toggleSetting } from './helpers';

const menu = (page: Page) => page.getByRole('menu', { name: 'View options and export' });
const item = (page: Page, name: string) => menu(page).getByRole('menuitem', { name });
const setting = (page: Page, name: string) => menu(page).getByRole('menuitemcheckbox', { name });

/** Nothing to scroll to in either direction, and all of it on the screen. */
async function expectToFit(page: Page) {
  // The menu grows into its place as it opens.
  await menu(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const { hidden, box, screen } = await menu(page).evaluate((el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect();
    return { hidden: [el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth], box: { left, top, right, bottom }, screen: { width: innerWidth, height: innerHeight } };
  });
  expect(hidden).toEqual([0, 0]);
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.top).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(screen.width);
  expect(box.bottom).toBeLessThanOrEqual(screen.height);
}

/** The controls that a finger would miss: a square of 40 px in their middle, with its corners a little rounded, is not all theirs. */
const cramped = (controls: Locator) =>
  controls.evaluateAll((all) => {
    const shown = all.filter((el) => el.getClientRects().length);
    const missed = shown.filter((el) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const points = [[-19.5, 0], [19.5, 0], [0, -19.5], [0, 19.5], [-16, -16], [16, -16], [-16, 16], [16, 16]];
      return !points.every(([dx, dy]) => el.contains(document.elementFromPoint(x + dx, y + dy)));
    });
    return { some: shown.length > 0, missed: missed.map((el) => el.getAttribute('aria-label') ?? el.textContent) };
  });

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });
  test.beforeEach(({ page }) => openScore(page));

  test('what you can do with the score is all in sight', async ({ page }) => {
    await openMenu(page);
    await expectToFit(page);
    for (const name of ['Find in this score', 'Go to a bar or letter', 'To practise', 'Magnifying glass', 'Performance lock', 'Layers and sharing', 'Crop margins', 'Export annotated PDF', 'Print', 'More settings', 'Tips']) await expect(item(page, name)).toBeInViewport({ ratio: 1 });
    // So are the settings that change from piece to piece.
    await expect(menu(page).getByRole('radiogroup', { name: 'Page colour' })).toBeInViewport({ ratio: 1 });
    await expect(setting(page, 'Half-page turns')).toBeInViewport({ ratio: 1 });
  });

  test('the other settings are one level further in, and stay open while you change them', async ({ page }) => {
    await openMenu(page);
    await expect(setting(page, 'Stylus only')).toBeHidden();
    await item(page, 'More settings').click();
    await expectToFit(page);
    await expect(item(page, 'Print')).toBeHidden();

    await setting(page, 'Stylus only').click();
    await expect(setting(page, 'Stylus only')).not.toBeChecked();
    await menu(page).getByRole('radio', { name: 'Light' }).click();
    await expect(menu(page).getByRole('radio', { name: 'Light' })).toBeChecked();
    await item(page, 'Back').click();
    await expect(item(page, 'Print')).toBeVisible();
    await setting(page, 'Half-page turns').click();
    await expect(setting(page, 'Half-page turns')).toBeChecked();
    await closeMenu(page);

    await page.reload();
    await ready(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    // It opens at the first level again.
    await openMenu(page);
    await expect(setting(page, 'Half-page turns')).toBeChecked();
    await item(page, 'More settings').click();
    await expect(setting(page, 'Stylus only')).not.toBeChecked();
    await expect(menu(page).getByRole('radio', { name: 'Light' })).toBeChecked();
  });

  test('the choice of pages to print is brought into sight', async ({ page }) => {
    await openMenu(page);
    await item(page, 'Print').click();
    await expect(page.locator('.menu-export')).toBeInViewport({ ratio: 1 });
  });

  test('the keyboard reaches the second level and comes back', async ({ page }) => {
    await page.getByRole('button', { name: 'View options and export' }).focus();
    await page.keyboard.press('Enter');
    await expect(item(page, 'Find in this score')).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowUp');
    await expect(item(page, 'More settings')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(item(page, 'Back')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(item(page, 'More settings')).toBeFocused();
    // Escape closes the menu from the second level too, in one press.
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'View options and export' })).toBeFocused();
  });

  test('a finger can hit everything in the menu', async ({ page }) => {
    await openMenu(page);
    await expectToFit(page);
    const controls = menu(page).locator('button, input');
    expect(await cramped(controls)).toEqual({ some: true, missed: [] });
    await item(page, 'More settings').click();
    expect(await cramped(controls)).toEqual({ some: true, missed: [] });
  });
});

test.describe('on a phone with little height', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('the first level still fits', async ({ page }) => {
    await openScore(page);
    await openMenu(page);
    await expectToFit(page);
  });
});

for (const viewport of [PHONE, { width: 375, height: 667 }]) {
  test.describe(`with a font that is wider than most, on ${viewport.width} by ${viewport.height}`, () => {
    test.use({ viewport });

    test('both levels fit', async ({ page }) => {
      await openScore(page);
      // Every device has its own font. This makes any of them about as wide as the widest.
      await page.addStyleTag({ content: '.menu { letter-spacing: 0.08em }' });
      await openMenu(page);
      await expectToFit(page);
      await item(page, 'More settings').click();
      await expectToFit(page);
    });
  });
}

for (const [held, viewport] of [['upright', undefined], ['on its side', LANDSCAPE]] as const) {
  test.describe(`on a tablet held ${held}`, () => {
    if (viewport) test.use({ viewport });

    test('the score and every setting are in sight at once', async ({ page }) => {
      await openScore(page);
      await openMenu(page);
      await expectToFit(page);
      await expect(item(page, 'More settings')).toBeHidden();
      for (const name of ['Half-page turns', 'Two pages in landscape', 'Carry on into the next tab', 'Hide the bars when you turn', 'Turn pages with your head', 'Stylus only', 'Stylus starts marking']) await expect(setting(page, name)).toBeVisible();
      for (const name of ['Page colour', 'Layout', 'Colour of the bars']) await expect(menu(page).getByRole('radiogroup', { name })).toBeVisible();
      // Nor does the choice of pages push anything out.
      await item(page, 'Export annotated PDF').click();
      await expect(page.locator('.menu-export')).toBeVisible();
      await expectToFit(page);
      expect(await cramped(menu(page).locator('button, input'))).toEqual({ some: true, missed: [] });
    });
  });
}

test.describe('on a tablet', () => {
  test.beforeEach(({ page }) => openScore(page));

  test('a setting is remembered', async ({ page }) => {
    await toggleSetting(page, 'Two pages in landscape');
    await chooseSetting(page, 'Page colour', 'Sepia');
    await page.reload();
    await ready(page);
    await openMenu(page);
    await expect(setting(page, 'Two pages in landscape')).not.toBeChecked();
    await expect(menu(page).getByRole('radio', { name: 'Sepia' })).toBeChecked();
  });

  test('the arrow keys move in the menu, not through the score', async ({ page }) => {
    await page.getByRole('button', { name: 'View options and export' }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await expect(item(page, 'Magnifying glass')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(item(page, 'Tips')).toBeFocused();
    // Down to the paper, and along it.
    await page.keyboard.press('Home');
    for (let n = 0; n < 8; n++) await page.keyboard.press('ArrowDown');
    await expect(menu(page).getByRole('radio', { name: 'White' })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(menu(page).getByRole('radio', { name: 'Sepia' })).toBeFocused();
    await expect(menu(page).getByRole('radio', { name: 'Sepia' })).toBeChecked();
    await page.keyboard.press('ArrowDown');
    await expect(setting(page, 'Half-page turns')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(setting(page, 'Half-page turns')).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await onPage(page, '1');
  });

  test('the tips open from the menu', async ({ page }) => {
    await openMenu(page);
    await item(page, 'Tips').click();
    await expect(menu(page)).toHaveCount(0);
    await expect(page.getByRole('complementary', { name: 'Tips' })).toBeVisible();
  });

  test('a finger can hit the tabs and the metronome, tuner and drone', async ({ page }) => {
    expect(await cramped(page.locator('.topbar button'))).toEqual({ some: true, missed: [] });
    await page.getByRole('button', { name: 'Metronome and tuner' }).click();
    const card = page.locator('.tools-card');
    for (const name of ['Metronome', 'Tuner', 'Drone']) {
      await card.getByRole('tab', { name }).click();
      // The card slides up as it opens.
      await card.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      expect(await cramped(card.locator('button, select, input'))).toEqual({ some: true, missed: [] });
    }
  });
});
