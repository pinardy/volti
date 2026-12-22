import { chooseSetting, drawn, expect, menuItem, onPage, openScore, pagesShown, picture, ready, storedScore, test, toggleSetting, turn } from './helpers';

test.use({ strictConsole: true });
test.beforeEach(({ page }) => openScore(page));

test('turning there and back shows the right music each time', async ({ page }) => {
  const first = await drawn(page, 1);
  await turn(page, 'ArrowRight', '2');
  expect((await drawn(page, 2)).dark).not.toBe(first.dark);
  await turn(page, 'ArrowLeft', '1');
  expect(await drawn(page, 1)).toEqual(first);
});

test('End and Home jump to the last page and the first', async ({ page }) => {
  const first = await drawn(page, 1);
  await turn(page, 'End', '24');
  await drawn(page, 24);
  await turn(page, 'Home', '1');
  expect(await drawn(page, 1)).toEqual(first);
});

test('zooming in draws the page sharper, and Fit page goes back', async ({ page }) => {
  const fitted = await drawn(page, 1);
  await page.mouse.move(410, 500);
  await page.keyboard.down('Control');
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -120);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await picture(page, 1))?.width).toBeGreaterThan(fitted.width * 1.5);
  await page.getByRole('button', { name: 'Fit page' }).click();
  await expect.poll(() => picture(page, 1)).toEqual(fitted);
  await expect(page.locator('.stage > .viewer canvas')).toHaveCount(1);
});

test('tapping the edges turns the page, and the middle hides and shows the bars', async ({ page }) => {
  await page.touchscreen.tap(780, 600);
  await onPage(page, '2');
  await expect(page.locator('.app.bars-off')).toHaveCount(1);
  await page.touchscreen.tap(410, 600);
  await expect(page.locator('.app.bars-off')).toHaveCount(0);
  await page.touchscreen.tap(40, 600);
  await onPage(page, '1');
});

test('half-page turns show the top of the next page over this one first', async ({ page }) => {
  await toggleSetting(page, 'Half-page turns');
  await turn(page, 'ArrowRight', '1,2');
  await drawn(page, 1);
  await drawn(page, 2);
  await turn(page, 'ArrowRight', '2');
  await turn(page, 'ArrowLeft', '1,2');
  await turn(page, 'ArrowLeft', '1');
});

test('auto paper follows the device into dark mode, also after a reload', async ({ page }) => {
  const night = page.locator('.stage .paper-night');
  await chooseSetting(page, 'Page colour', 'Auto');
  await expect(night).toHaveCount(0);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(night).not.toHaveCount(0);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(night).toHaveCount(0);
  await page.reload();
  await ready(page);
  await expect(night).toHaveCount(0);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(night).not.toHaveCount(0);
});

test('night paper can be chosen, and taken back', async ({ page }) => {
  const night = page.locator('.stage .paper-night');
  await chooseSetting(page, 'Page colour', 'Night');
  await expect(night).not.toHaveCount(0);
  await chooseSetting(page, 'Page colour', 'White');
  await expect(night).toHaveCount(0);
});

test('detecting margins hides blank borders, so the music is larger', async ({ page }) => {
  const width = () => page.locator('.stage .sheet').evaluate((el) => el.getBoundingClientRect().width);
  const before = await width();
  await menuItem(page, 'Crop margins');
  await page.getByRole('button', { name: 'Detect margins' }).click();
  await expect.poll(async () => (await storedScore(page)).crop?.left ?? 0).toBeGreaterThan(0.02);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Crop margins' })).toHaveCount(0);
  await expect.poll(width).toBeGreaterThan(before);
  expect(await pagesShown(page)).toBe('1');
});
