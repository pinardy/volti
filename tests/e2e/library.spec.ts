import type { Page } from '@playwright/test';
import { expect, exportPdf, openScore, showBars, test } from './helpers';

/** Which files of code have been fetched so far. */
function codeFetched(page: Page) {
  const fetched: string[] = [];
  page.on('request', (r) => fetched.push(r.url().split('/').pop()!));
  return (name: string) => fetched.some((f) => new RegExp(`^${name}-.*\\.js$`).test(f));
}

test('the code that writes PDFs and backups is fetched only when it is needed', async ({ page }) => {
  const has = codeFetched(page);
  await openScore(page);
  expect([has('es'), has('backup'), has('exportPdf')]).toEqual([false, false, false]);
  await exportPdf(page, 'all');
  expect([has('es'), has('exportPdf')]).toEqual([true, true]);
  expect(has('backup')).toBe(false);
});

test('the library can be backed up to a file', async ({ page }) => {
  const has = codeFetched(page);
  await openScore(page);
  await showBars(page);
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByText('Backup', { exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Back up library/ }).click();
  expect((await download).suggestedFilename()).toMatch(/^Volti backup .*\.zip$/);
  expect(has('backup')).toBe(true);
});
