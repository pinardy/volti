import { attributes, drag, expect, inHand, line, openScore, storedItems, stopAnnotating, strokes, take, test, turn } from './helpers';

test.beforeEach(({ page }) => openScore(page));

test('a line follows the pointer while it is drawn, and is kept', async ({ page }) => {
  await page.getByRole('button', { name: 'Annotate' }).click();
  await page.mouse.move(300, 400);
  await page.mouse.down();
  await page.mouse.move(400, 430, { steps: 10 });
  await expect(strokes(page)).toHaveCount(1);
  const early = (await strokes(page).getAttribute('d'))!.length;
  await page.mouse.move(480, 380, { steps: 10 });
  await expect.poll(async () => (await strokes(page).getAttribute('d'))!.length).toBeGreaterThan(early);
  await page.mouse.up();
  await expect(strokes(page)).toHaveCount(1);
  await expect.poll(async () => (await storedItems(page, 1)).length).toBe(1);
});

test('the eraser removes a line, and undo brings it back', async ({ page }) => {
  await take(page, 'p');
  await drag(page, [300, 400], [480, 420]);
  await expect(strokes(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Eraser' }).click();
  await drag(page, [280, 380], [400, 420]);
  await expect(strokes(page)).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(strokes(page)).toHaveCount(1);
});

test('markings stay on the page they were made on', async ({ page }) => {
  await take(page, 'p');
  await drag(page, [300, 400], [480, 420]);
  await expect(strokes(page)).toHaveCount(1);
  await stopAnnotating(page);
  await turn(page, 'ArrowRight', '2');
  await expect(strokes(page)).toHaveCount(0);
  await turn(page, 'ArrowLeft', '1');
  await expect(strokes(page)).toHaveCount(1);
});

test('each tool has a key, and page keys still turn while annotating', async ({ page }) => {
  await expect(page.locator('.palette')).toHaveCount(0);
  await page.keyboard.press('p');
  await expect(inHand(page, 'Pen')).toHaveCount(1);
  await page.keyboard.press('h');
  await expect(inHand(page, 'Highlighter')).toHaveCount(1);
  await page.keyboard.press('2');
  await expect(page.locator('.palette-colours .swatch').nth(1)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('l');
  await expect(page.locator('.tray-shapes')).toBeVisible();
  await page.keyboard.press('s');
  await expect(page.locator('.tray-stamps')).toBeVisible();
  await page.keyboard.press('v');
  await expect(inHand(page, 'Select')).toHaveCount(1);
  await turn(page, 'ArrowRight', '2');
  await turn(page, 'ArrowLeft', '1');
  await page.keyboard.press('e');
  await expect(inHand(page, 'Eraser')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.palette')).toHaveCount(0);
});

test('a tooltip names the tool and its key', async ({ page }) => {
  await take(page, 'e');
  await page.locator('.palette').getByRole('button', { name: 'Pen' }).hover();
  await expect(page.locator('.tooltip')).toHaveText('Pen (P)');
});

test('tapping the colour in use opens the sizes and all colours', async ({ page }) => {
  await take(page, 'p');
  await page.locator('.palette-colours .swatch.is-on').click();
  await expect(page.locator('.size-picker')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.size-picker')).toHaveCount(0);
  await expect(page.locator('.palette')).toBeVisible();
});

test('a fainter pen marks new lines only', async ({ page }) => {
  await take(page, 'p');
  await drag(page, [200, 300], [500, 320]);
  await page.locator('.palette').getByRole('button', { name: 'Pen' }).click();
  await page.getByRole('slider', { name: 'Pen opacity' }).fill('0.4');
  await expect(page.locator('.size-picker-opacity output')).toHaveText('40%');
  await page.keyboard.press('Escape');
  await expect(page.locator('.size-picker')).toHaveCount(0);
  await page.mouse.move(200, 500);
  await page.mouse.down();
  for (const [x, y] of line([200, 500], [500, 520])) await page.mouse.move(x, y);
  await page.mouse.up();
  await expect.poll(() => attributes(strokes(page), 'opacity')).toEqual([null, '0.4']);
});
