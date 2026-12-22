import type { Page } from '@playwright/test';
import { expect, inHand, openScore, storedItems, take, test } from './helpers';

const editor = (page: Page) => page.locator('textarea.text-editor');
const lines = (page: Page) => page.locator('.stage .ink-main text tspan');
const THREE = ['pizz. here', 'then arco', 'and a much longer third line'];

/** Three lines of text on the page, written with the text tool and finished by tapping elsewhere. */
async function writeThree(page: Page) {
  await take(page, 't');
  await page.mouse.click(200, 1000);
  await expect(editor(page)).toBeFocused();
  for (const [i, words] of THREE.entries()) {
    if (i) await page.keyboard.press('Enter');
    await page.keyboard.type(words);
  }
  await page.mouse.click(600, 500);
  await expect(editor(page)).toHaveCount(0);
  await expect(lines(page)).toHaveText(THREE);
}

test.beforeEach(({ page }) => openScore(page));

test('the text box grows with what is typed, and typing never changes the tool', async ({ page }) => {
  await take(page, 't');
  await page.mouse.click(200, 1000);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('pizz. her');
  await page.keyboard.press('p');
  await expect(editor(page)).toHaveValue('pizz. herp');
  await expect(inHand(page, 'Text')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await page.keyboard.type('then arco');
  const small = (await editor(page).boundingBox())!;
  await page.keyboard.press('Enter');
  await page.keyboard.type('and a much longer third line');
  const large = (await editor(page).boundingBox())!;
  expect(large.height).toBeGreaterThan(small.height * 1.3);
  expect(large.width).toBeGreaterThan(small.width);
});

test('tapping elsewhere finishes the text, its lines evenly spaced', async ({ page }) => {
  await writeThree(page);
  const y = await lines(page).evaluateAll((all) => all.map((l) => Number(l.getAttribute('y'))));
  expect(y[1]).toBeGreaterThan(y[0]);
  expect(y[2] - y[1]).toBeCloseTo(y[1] - y[0], 2);
});

test('tapping any line edits the whole text; Ctrl+Enter finishes and drops empty lines at the end', async ({ page }) => {
  await writeThree(page);
  const second = (await lines(page).nth(1).boundingBox())!;
  await page.mouse.click(second.x + 20, second.y + second.height / 2);
  await expect(editor(page)).toHaveValue(THREE.join('\n'));
  await page.keyboard.press('Control+End');
  await page.keyboard.type('!');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+Enter');
  await expect(editor(page)).toHaveCount(0);
  await expect(lines(page)).toHaveText([THREE[0], THREE[1], `${THREE[2]}!`]);
  await expect.poll(() => storedItems(page, 1)).toMatchObject([{ type: 'text', text: `${THREE.join('\n')}!` }]);
});

test('selecting text of several lines boxes all of them', async ({ page }) => {
  await writeThree(page);
  await take(page, 'v');
  await page.mouse.move(150, 960);
  await page.mouse.down();
  for (const [x, y] of [[700, 960], [700, 1100], [150, 1100], [150, 960]]) await page.mouse.move(x, y, { steps: 10 });
  await page.mouse.up();
  const box = (await page.locator('.sel-box').boundingBox())!;
  const text = (await page.locator('.stage .ink-main text').boundingBox())!;
  expect(box.y).toBeLessThanOrEqual(text.y + 2);
  expect(box.y + box.height).toBeGreaterThanOrEqual(text.y + text.height - 2);
  expect(box.width).toBeGreaterThanOrEqual(text.width - 2);
  // The first Escape lets go of the text, the second is done annotating.
  await page.keyboard.press('Escape');
  await expect(page.locator('.sel-box')).toHaveCount(0);
  await expect(page.locator('.palette')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.palette')).toHaveCount(0);
});
