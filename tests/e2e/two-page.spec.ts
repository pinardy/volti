import { drawn, expect, fixture, LANDSCAPE, onPage, openScore, pagesShown, showBars, test, turn } from './helpers';

test.use({ viewport: LANDSCAPE, strictConsole: true });
test.beforeEach(({ page }) => openScore(page));

test('two pages show side by side and turn together', async ({ page }) => {
  await onPage(page, '1,2');
  await turn(page, 'ArrowRight', '3,4');
  await drawn(page, 3);
  await drawn(page, 4);
  await turn(page, 'ArrowLeft', '1,2');
});

test('a second score opens in a tab, and each tab keeps its place', async ({ page }) => {
  await turn(page, 'ArrowRight', '3,4');
  await showBars(page);
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.locator('.drawer').getByRole('button', { name: /Add PDFs/ }).click();
  await (await chooser).setFiles(fixture('owner-only'));
  await expect(page.locator('.tab')).toHaveCount(2);
  await expect(page.locator('.tab.is-active')).toHaveText('owner only');
  await onPage(page, '1,2');
  await drawn(page, 1);
  await page.keyboard.press('[');
  await expect(page.locator('.tab.is-active')).toHaveText('score');
  await onPage(page, '3,4');
  await drawn(page, 3);
  // The still picture that covers the switch is gone again.
  await expect(page.locator('.viewer-cover > *')).toHaveCount(0);
  await page.keyboard.press(']');
  await onPage(page, '1,2');
  await showBars(page);
  await page.getByRole('button', { name: 'Close owner only' }).click();
  await expect(page.locator('.tab')).toHaveCount(1);
  await onPage(page, '3,4');
  await drawn(page, 3);
  expect(await pagesShown(page)).toBe('3,4');
});
