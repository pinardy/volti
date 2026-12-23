import type { Page } from '@playwright/test';
import { expect, openScore, ready, showBars, test } from './helpers';

const IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const card = (page: Page) => page.locator('.install-card');
const kept = (page: Page) => page.locator('.kept-line');

async function openLibrary(page: Page) {
  await showBars(page);
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Close library' })).toBeVisible();
}
/** Gone altogether, as the card in it is also on the start screen. */
async function closeLibrary(page: Page) {
  const close = page.getByRole('button', { name: 'Close library' });
  await close.click();
  await expect(close).toHaveCount(0);
}
const openBackup = (page: Page) => page.getByRole('tab', { name: /Backup/ }).click();
/** To the start screen, with the recent scores. */
async function closeScore(page: Page) {
  await showBars(page);
  await page.locator('.tab').getByRole('button', { name: /^Close/ }).click();
  await expect(page.getByRole('heading', { name: 'Back to the music' })).toBeVisible();
}
/** What was asked of storage has been answered: the card would be on screen by now. */
const settled = (page: Page) => page.waitForTimeout(400);

/** Wait until the app has stored that the card is done with. It stores this after the card has gone, so a reload straight away could come first. */
const putAway = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const q = indexedDB.open('leggio');
            q.onsuccess = () => {
              const get = q.result.transaction('kv').objectStore('kv').get('installCardSeen');
              get.onsuccess = () => {
                q.result.close();
                resolve(get.result === true);
              };
            };
          }),
      ),
    )
    .toBe(true);

type Offered = { __prompted: number };
/** Chrome says that Volti can be installed. */
const offerInstall = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as Offered;
    w.__prompted = 0;
    const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: () => Promise.resolve(w.__prompted++) });
    window.dispatchEvent(offer);
    return offer.defaultPrevented;
  });
const prompted = (page: Page) => page.evaluate(() => (window as unknown as Offered).__prompted);

/** Whether the browser has promised to keep the storage, before and after being asked. */
const storageSays = (page: Page, persisted: boolean, persist: boolean) =>
  page.addInitScript(
    ([persisted, persist]) => {
      let now = persisted;
      navigator.storage.persisted = () => Promise.resolve(now);
      navigator.storage.persist = () => Promise.resolve((now ||= persist));
    },
    [persisted, persist],
  );

/** Opened as an installed app. */
const asApp = (page: Page) =>
  page.addInitScript(() => {
    const ask = window.matchMedia.bind(window);
    window.matchMedia = (query) => ask(query.includes('display-mode: standalone') ? 'all' : query);
  });

test.describe('on an iPad', () => {
  test.use({ userAgent: IPAD });

  test('an empty library says to put Volti on the Home Screen before adding music', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('.install-first')).toContainText('Before you add your music');
    await openScore(page);
    await closeScore(page);
    // The card takes over: from here on the scores have to be moved.
    await expect(page.locator('.install-first')).toHaveCount(0);
    await expect(card(page)).toBeVisible();
  });

  test('the Home Screen app does not say to put itself there', async ({ page }) => {
    await asApp(page);
    await page.goto('./');
    await expect(page.getByRole('button', { name: 'Add PDFs' })).toBeVisible();
    await expect(page.locator('.install-first')).toHaveCount(0);
  });

  test('the card says to back up, then add Volti to the Home Screen, and once put away stays away', async ({ page }) => {
    await page.goto('./');
    await settled(page);
    // Nothing to lose yet.
    await expect(card(page)).toHaveCount(0);
    await openScore(page);
    await settled(page);
    // Nor while reading.
    await expect(card(page)).toHaveCount(0);

    await openLibrary(page);
    await expect(card(page)).toContainText('Safari may clear your scores if you do not open Volti for about a week');
    await expect(card(page).locator('li')).toHaveText([/^Back up first\. .*starts empty.*do not appear there/, /Share.*Add to Home Screen/, /restore the backup there/]);
    await closeLibrary(page);
    await closeScore(page);
    await card(page).getByRole('button', { name: 'Go to Backup' }).click();
    await expect(page.getByRole('button', { name: 'Back up library' })).toBeVisible();
    await expect(kept(page)).toContainText('Safari may clear this library');
    await expect(kept(page)).toContainText('starts with an empty library of its own');
    await closeLibrary(page);

    await card(page).getByRole('button', { name: 'Do not show again' }).click();
    await expect(card(page)).toHaveCount(0);
    await putAway(page);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Back to the music' })).toBeVisible();
    await settled(page);
    await expect(card(page)).toHaveCount(0);
    await openLibrary(page);
    await settled(page);
    await expect(card(page)).toHaveCount(0);
  });

  test('the sample alone brings no card', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Try a sample score' }).click();
    await ready(page);
    await page.locator('.gesture-hint button').click();
    await closeScore(page);
    await settled(page);
    await expect(card(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Back to the music' })).toBeVisible();
    await settled(page);
    await expect(card(page)).toHaveCount(0);
  });

  test('storage that Safari calls persistent is still not said to be kept', async ({ page }) => {
    await storageSays(page, true, true);
    await openScore(page);
    await openLibrary(page);
    await openBackup(page);
    await settled(page);
    await expect(kept(page)).toContainText('Safari may clear this library');
  });

  test('from the Home Screen there is no card, and the library is kept', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await openScore(page);
    await openLibrary(page);
    await settled(page);
    await expect(card(page)).toHaveCount(0);
    await openBackup(page);
    await expect(kept(page)).toHaveText('This library is kept until you delete it, or remove Volti from the Home Screen.');
  });
});

test('where the browser offers it, a button installs Volti', async ({ page }) => {
  await storageSays(page, false, false);
  await openScore(page);
  await openLibrary(page);
  await settled(page);
  await expect(card(page)).toHaveCount(0);
  expect(await offerInstall(page)).toBe(true);
  await expect(card(page)).toContainText('Your library comes along as it is');
  await card(page).getByRole('button', { name: 'Install' }).click();
  await expect.poll(() => prompted(page)).toBe(1);
  await expect(card(page)).toHaveCount(0);

  // The card is done with, but the way to install stays under Backup.
  await putAway(page);
  await page.reload();
  await ready(page);
  await offerInstall(page);
  await openLibrary(page);
  await settled(page);
  await expect(card(page)).toHaveCount(0);
  await openBackup(page);
  await expect(kept(page)).toContainText('This browser may clear this library');
  await kept(page).getByRole('button', { name: 'Install Volti' }).click();
  await expect.poll(() => prompted(page)).toBe(1);
  await expect(kept(page)).toContainText('Keep a recent backup.');
});

test('an offer to install shows nothing with an empty library or while reading', async ({ page }) => {
  await page.goto('./');
  await offerInstall(page);
  await settled(page);
  await expect(card(page)).toHaveCount(0);
  await openScore(page);
  await offerInstall(page);
  await settled(page);
  await expect(card(page)).toHaveCount(0);
});

test('storage the browser made persistent is said to be kept', async ({ page }) => {
  await storageSays(page, true, true);
  await openScore(page);
  await openLibrary(page);
  await openBackup(page);
  await expect(kept(page)).toHaveText('This library is kept until you delete it, or clear the browser’s data.');
});

test('an installed app has no card, asks for storage that is kept, and says what it got', async ({ page, context }) => {
  await asApp(page);
  await storageSays(page, false, true);
  await openScore(page);
  await offerInstall(page);
  await openLibrary(page);
  await settled(page);
  await expect(card(page)).toHaveCount(0);
  await openBackup(page);
  await expect(kept(page)).toContainText('This library is kept until you delete it');

  // Installed, but the browser would not promise.
  const other = await context.newPage();
  await asApp(other);
  await storageSays(other, false, false);
  await other.goto('./');
  await ready(other);
  await openLibrary(other);
  await openBackup(other);
  await settled(other);
  await expect(kept(other)).toContainText('This browser may clear this library');
});
