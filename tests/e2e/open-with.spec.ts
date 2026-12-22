import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { expect, ready, scan, SCORE, stored, test, toast } from './helpers';

const names = async (page: Page) => (await stored(page)).scores.map((s) => s.name).sort();
type Launch = { __launch(params: { files: { getFile(): Promise<File> }[] }): Promise<void> };

/** The file manager hands Volti a file. */
const launch = (page: Page, name: string, type: string, bytes: Buffer) =>
  page.evaluate(
    ({ name, type, base64 }) => {
      const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      void (window as unknown as Launch).__launch({ files: [{ getFile: () => Promise.resolve(new File([data], name, { type })) }] });
    },
    { name, type, base64: bytes.toString('base64') },
  );

test.describe('from the share sheet', () => {
  // The service worker takes what is shared.
  test.use({ serviceWorkers: 'allow' });
  test('a shared PDF is added and opened; sharing it again makes no copy', async ({ page }) => {
    await page.goto('./');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const share = async () => {
      await page.evaluate(() => {
        const form = document.createElement('form');
        form.method = 'POST';
        form.enctype = 'multipart/form-data';
        form.action = './share-target';
        form.innerHTML = '<input type="file" name="scores" multiple>';
        form.id = 'share';
        document.body.append(form);
      });
      await page.setInputFiles('#share input', SCORE);
      const landed = page.waitForEvent('framenavigated');
      await page.evaluate(() => document.querySelector<HTMLFormElement>('#share')!.submit());
      await landed;
      await ready(page);
    };
    await share();
    // Off the address, so a reload does not look for the files again.
    await expect.poll(() => new URL(page.url()).search).toBe('');
    expect(await names(page)).toEqual(['score']);
    expect(await page.evaluate(async () => (await (await caches.open('volti-shared')).keys()).length)).toBe(0);
    await share();
    await expect(page.locator('.tab.is-active')).toHaveText('score');
    expect(await names(page)).toEqual(['score']);
  });
});

test('a PDF opened from the file manager is added in a tab of its own; anything else is refused', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'launchQueue', { configurable: true, value: { setConsumer: (c: Launch['__launch']) => ((window as unknown as Launch).__launch = c) } });
  });
  await page.goto('./');
  await page.waitForFunction(() => '__launch' in window);
  await launch(page, 'vector.pdf', 'application/pdf', await readFile(SCORE));
  await ready(page);
  await launch(page, 'Etude 3.pdf', 'application/pdf', (await scan()).buffer);
  await expect(page.locator('.tab.is-active')).toHaveText('Etude 3');
  await expect.poll(() => names(page)).toEqual(['Etude 3', 'vector']);
  await launch(page, 'notes.txt', 'text/plain', Buffer.from('hi'));
  await expect(toast(page)).toContainText('PDF files only');
  expect(await names(page)).toEqual(['Etude 3', 'vector']);
});
