import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { expect, onPage, ready, showBars, stored, test, toast, turn } from './helpers';

const TITLE = 'A sample for the stand';
const sampleButton = (page: Page) => page.getByRole('button', { name: 'Try a sample score' });
const scores = async (page: Page) => (await stored(page)).scores.map((s) => [s.name, s.composer, s.pageCount]);

async function openSample(page: Page) {
  await sampleButton(page).click();
  await ready(page);
  await page.locator('.gesture-hint button').click();
  await expect(page.locator('.gesture-hint')).toHaveCount(0);
}

test('the sample is fetched when it is asked for, and opens as a score with its pages', async ({ page }) => {
  const fetched: string[] = [];
  page.on('request', (r) => r.url().endsWith('/sample.pdf') && fetched.push(r.url()));
  await page.goto('./');
  await expect(sampleButton(page)).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(fetched).toEqual([]);

  await openSample(page);
  expect(fetched).toHaveLength(1);
  await expect(page.locator('.tab.is-active')).toHaveText(TITLE);
  await onPage(page, '1');
  await turn(page, 'ArrowRight', '2');
  await turn(page, 'ArrowRight', '3');
  await turn(page, 'ArrowLeft', '2');
  expect(await scores(page)).toEqual([[TITLE, 'Beethoven, arranged for Volti', 3]]);
});

test('asking for the sample twice adds it once', async ({ page }) => {
  await page.goto('./');
  // Both taps land before the first has opened anything.
  await sampleButton(page).evaluate((button: HTMLElement) => {
    button.click();
    button.click();
  });
  await ready(page);
  await expect(page.locator('.tab')).toHaveCount(1);
  expect(await scores(page)).toHaveLength(1);
});

test('the sample can be deleted like any score, and asked for again', async ({ page }) => {
  await page.goto('./');
  await openSample(page);
  await showBars(page);
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: `Details of ${TITLE}` }).click();
  await page.getByRole('button', { name: `Delete ${TITLE}` }).click();
  await expect(toast(page)).toContainText(`Deleted “${TITLE}”`);
  await page.getByRole('button', { name: 'Close library' }).click();
  await expect(page.getByRole('heading', { name: 'Nothing on the stand yet' })).toBeVisible();
  await expect.poll(() => scores(page), { timeout: 15_000 }).toEqual([]);
  await sampleButton(page).click();
  await ready(page);
  expect(await scores(page)).toHaveLength(1);
});

test('a sample that cannot be fetched says so and adds nothing', async ({ page }) => {
  await page.route('**/sample.pdf', (route) => route.abort());
  await page.goto('./');
  await sampleButton(page).click();
  await expect(toast(page)).toContainText('The sample could not be fetched');
  expect(await scores(page)).toEqual([]);
});

test('paper music can be scanned, and the tips opened, from an empty library', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Scan paper music' }).click();
  await expect(page.locator('.scan')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Tips', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Tips' })).toBeVisible();
});

test.describe('without a connection', () => {
  test.use({ serviceWorkers: 'allow' });
  test('the sample is there', async ({ page, context }) => {
    expect(readFileSync('dist/sw.js', 'utf8')).toContain('"sample.pdf"');
    await page.goto('./');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await sampleButton(page).click();
    await ready(page);
    await expect(page.locator('.tab.is-active')).toHaveText(TITLE);
  });
});
