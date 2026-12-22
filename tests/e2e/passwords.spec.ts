import type { Page } from '@playwright/test';
import { addPdfs, expect, fixture, ready, stored, test } from './helpers';

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Password needed' });
const unlock = async (page: Page, password: string) => {
  await dialog(page).getByRole('textbox', { name: 'Password' }).fill(password);
  await page.keyboard.press('Enter');
};
/** Whether any PDF kept on the device is still protected. */
const anyLocked = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const q = indexedDB.open('leggio');
      q.onsuccess = () => resolve(q.result);
    });
    const files = await new Promise<ArrayBuffer[]>((resolve) => {
      const q = db.transaction('files').objectStore('files').getAll();
      q.onsuccess = () => resolve(q.result as ArrayBuffer[]);
    });
    db.close();
    return files.map((f) => new TextDecoder('latin1').decode(f).includes('/Encrypt'));
  });

test('a protected PDF asks for its password again until it is right, and one can be left out', async ({ page }) => {
  await page.goto('./');
  await addPdfs(page, [fixture('locked-aes256'), fixture('locked-rc4'), fixture('score')]);
  await expect(dialog(page)).toContainText('locked-aes256');
  await unlock(page, 'wrong');
  await expect(dialog(page).getByRole('alert')).toContainText('does not open it');
  await unlock(page, 'open sesame');
  await expect(dialog(page)).toContainText('locked-rc4');
  await dialog(page).getByRole('button', { name: 'Do not add' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(async () => (await stored(page)).scores.map((s) => s.name).sort()).toEqual(['locked aes256', 'score']);
  const { scores } = await stored(page);
  expect(scores.find((s) => s.name === 'locked aes256')).toMatchObject({ composer: 'A. Composer', pageCount: 3 });
  expect(await anyLocked(page)).toEqual([false, false]);
});

for (const kind of ['rc4', 'aes128', 'aes256']) {
  test(`a PDF protected with ${kind} is unlocked for good, and can be read and searched`, async ({ page }) => {
    await page.goto('./');
    await addPdfs(page, fixture(`locked-${kind}`));
    await unlock(page, 'open sesame');
    await ready(page);
    expect(await anyLocked(page)).toEqual([false]);
    await page.reload();
    await ready(page);
    await expect(dialog(page)).toHaveCount(0);
    await page.keyboard.press('Control+f');
    await page.getByRole('searchbox', { name: 'Find in this score' }).fill('no. 2');
    await expect(page.locator('.drawer .row')).toHaveCount(1);
    await expect(page.locator('.drawer .row')).toContainText('Page 2');
  });
}

test('a PDF that only its owner may change opens without a password', async ({ page }) => {
  await page.goto('./');
  await addPdfs(page, fixture('owner-only'));
  await ready(page);
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(async () => (await stored(page)).scores).toMatchObject([{ name: 'owner only', composer: 'A. Composer', pageCount: 3 }]);
});
