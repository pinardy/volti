import type { BrowserContext, Page } from '@playwright/test';
import { appendFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { writeServiceWorker } from '../../vite.config';
import { UPDATE_TEXT } from '../../src/update';
import { SCORE, addPdfs, test as base, drag, expect, fixture, menuItem, onPage, openMenu, openScore, ready, showBars, stopAnnotating, stored, take, toast, turn } from './helpers';

/** The worker of tablets that have not opened Volti since updates began to keep the last version's files. */
const FIRST_WORKER = 'tests/fixtures/sw.first.js';
/** A file that keeps its name from version to version. */
const MODEL = 'models/tiny_face_detector_model-weights_manifest.json';
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };

interface Site {
  url: string;
  /** The version it serves, or null when it cannot be reached. */
  version: string | null;
  /** A version whose index.html it still serves, as a host may for a while after a release. */
  lateIndex: string | null;
}

let folder: string;

/** dist as another release would be: other names in assets/, and a model that changed but kept its name. */
function release(version: string, worker?: string) {
  const root = join(folder, version);
  cpSync('dist', root, { recursive: true });
  const assets = join(root, 'assets');
  const names = readdirSync(assets).map((from) => [from, from.replace(/-[\w-]{8}(\.\w+)$/, `-${version}$1`)]);
  for (const [from, to] of names) renameSync(join(assets, from), join(assets, to));
  for (const file of [join(root, 'index.html'), ...readdirSync(assets).map((name) => join(assets, name))]) {
    writeFileSync(file, names.reduce((text, [from, to]) => text.replaceAll(from, to), readFileSync(file, 'utf8')));
  }
  appendFileSync(join(root, MODEL), `\n${version}`);
  // Stands for the PDF worker, which fetches its decoders itself.
  writeFileSync(join(assets, `probe-${version}.js`), `fetch('../${MODEL}').then((r) => r.text()).then((t) => postMessage(t));`);
  writeServiceWorker(root, worker);
}

const test = base.extend<{ site: Site }>({
  // oxlint-disable-next-line no-empty-pattern
  site: async ({}, provide) => {
    const site: Site = { url: '', version: 'v1', lateIndex: null };
    const server = createServer((request, response) => {
      if (!site.version) return void request.socket.destroy();
      const path = new URL(request.url!, 'http://localhost').pathname.replace(/\/$/, '/index.html');
      try {
        const body = readFileSync(join(folder, (path === '/index.html' && site.lateIndex) || site.version, path));
        // Kept by the browser for ten minutes, as GitHub Pages asks.
        response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' }).end(body);
      } catch {
        response.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    site.url = `http://localhost:${(server.address() as AddressInfo).port}/`;
    await provide(site);
    server.closeAllConnections();
    server.close();
  },
  baseURL: async ({ site }, provide) => provide(site.url),
});
test.use({ serviceWorkers: 'allow' });

test.beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'volti-update-'));
  release('v1', FIRST_WORKER);
  release('v2');
  release('v3');
});
test.afterAll(() => rmSync(folder, { recursive: true, force: true }));

const cacheName = (version: string) => `volti-${/const VERSION = '(\w+)'/.exec(readFileSync(join(folder, version, 'sw.js'), 'utf8'))![1]}`;

/** Until the browser has dealt with `version`: its cache has the index.html of `index`, and no worker is on its way in. */
const settled = (page: Page, version: string, index = version) =>
  expect
    .poll(() =>
      page.evaluate(
        async ([name, script]) => {
          const registration = await navigator.serviceWorker.getRegistration();
          const html = await (await caches.match('index.html', { cacheName: name }))?.text();
          return registration?.active?.state === 'activated' && !registration.installing && !registration.waiting && !!html?.includes(script);
        },
        [cacheName(version), `-${index}.js`] as const,
      ),
    )
    .toBe(true);

/** As ten minutes later: only what the service worker keeps is left. */
async function forgetHttpCache(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.clearBrowserCache');
  await cdp.detach();
}

async function open(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto('./');
  await ready(page);
  return page;
}

const runs = (page: Page) => page.evaluate(() => /-(v\d)\.js/.exec(document.querySelector<HTMLScriptElement>('script[src*="index-"]')!.src)![1]);

/** The version of the model that the page gets, and that a worker started by the page gets. */
const modelsOf = async (page: Page) =>
  page.evaluate(
    async ([model, version]) => {
      const direct = await (await fetch(model)).text();
      const byWorker = await new Promise<string>((resolve, reject) => {
        const worker = new Worker(`assets/probe-${version}.js`);
        worker.onmessage = (e) => resolve(e.data as string);
        worker.onerror = () => reject(new Error('The worker could not be fetched.'));
      });
      return [direct, byWorker].map((text) => text.split('\n').pop());
    },
    [MODEL, await runs(page)] as const,
  );

const versionCaches = (page: Page) => page.evaluate(async () => (await caches.keys()).filter((k) => /^(leggio|volti)-/.test(k) && !['volti-runtime', 'volti-shared', 'volti-pages'].includes(k)));

async function chooseExport(page: Page) {
  await page.getByRole('button', { name: 'View options and export' }).click();
  await page.locator('.menu-item', { hasText: 'Export annotated' }).click();
  await page.locator('.menu-export > button', { hasText: 'All' }).click();
}

async function exports(page: Page) {
  const download = page.waitForEvent('download', { timeout: 15_000 });
  await chooseExport(page);
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
}

test('the first opening after an update works to the end, and the next runs the new version', async ({ page, context, site }) => {
  await openScore(page);
  await settled(page, 'v1');
  await page.evaluate(async () => {
    await caches.open('leggio-old');
    await (await caches.open('volti-shared')).put('shared/1', new Response('kept'));
  });
  await page.close();

  site.version = 'v2';
  const first = await open(context);
  await settled(first, 'v2');
  await forgetHttpCache(first);
  expect(await runs(first)).toBe('v1');
  await exports(first);
  expect(await modelsOf(first)).toEqual(['v1', 'v1']);
  await first.close();

  // The new version is all there without the network, and only it is left.
  site.version = null;
  const next = await open(context);
  expect(await runs(next)).toBe('v2');
  expect(await modelsOf(next)).toEqual(['v2', 'v2']);
  await exports(next);
  await expect.poll(() => versionCaches(next)).toEqual([cacheName('v2')]);
  expect(await next.evaluate(async () => (await caches.match('shared/1', { cacheName: 'volti-shared' }))?.text())).toBe('kept');
});

test('a window left open keeps its version through two updates, beside newer windows', async ({ page, context, site }) => {
  await openScore(page);
  await settled(page, 'v1');
  site.version = 'v2';
  await (await open(context)).close();
  await settled(page, 'v2');
  const second = await open(context);
  site.version = 'v3';
  await (await open(context)).close();
  await settled(page, 'v3');
  const third = await open(context);

  await forgetHttpCache(page);
  site.version = null;
  for (const [window, version] of [[page, 'v1'], [second, 'v2'], [third, 'v3']] as const) {
    expect(await runs(window)).toBe(version);
    expect(await modelsOf(window)).toEqual([version, version]);
    await window.bringToFront();
    await exports(window);
  }

  // Each version goes once no window runs it.
  await page.close();
  const fourth = await open(context);
  await expect.poll(() => versionCaches(fourth)).toEqual([cacheName('v2'), cacheName('v3')]);
  await second.close();
  await fourth.reload();
  await expect.poll(() => versionCaches(fourth)).toEqual([cacheName('v3')]);
});

test('an update is not stored with the index.html of another version', async ({ page, context, site }) => {
  await openScore(page);
  await settled(page, 'v1');
  await page.close();

  // The host is behind: the update is refused, and the version in use stays whole.
  site.version = 'v2';
  site.lateIndex = 'v1';
  const early = await open(context);
  await settled(early, 'v2', 'v1');
  await early.close();
  const still = await open(context);
  expect(await runs(still)).toBe('v1');
  await exports(still);
  await still.close();

  // It has caught up, while the browser's own cache still holds the old page.
  site.lateIndex = null;
  const caughtUp = await open(context);
  await settled(caughtUp, 'v2');
  await caughtUp.close();
  expect(await runs(await open(context))).toBe('v2');
});

test('a PDF from the share sheet is still taken in', async ({ page, site }) => {
  site.version = 'v2';
  await openScore(page);
  await settled(page, 'v2');
  // The same post as Android sends. A comment at the end makes it another file than the score in the library.
  const chosen = page.waitForEvent('filechooser');
  await page.evaluate(() => {
    const form = Object.assign(document.createElement('form'), { method: 'post', enctype: 'multipart/form-data', action: 'share-target' });
    const input = Object.assign(document.createElement('input'), { type: 'file', name: 'scores' });
    form.append(input);
    document.body.append(form);
    input.onchange = () => form.submit();
    input.click();
  });
  const opened = page.waitForEvent('domcontentloaded');
  await (await chosen).setFiles({ name: 'Shared.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([readFileSync(SCORE), Buffer.from('\n% shared\n')]) });
  await opened;
  await ready(page);
  await expect.poll(async () => (await stored(page)).scores.length).toBe(2);
});

test('says to reopen Volti when a part of it cannot be fetched', async ({ page, site }) => {
  await openScore(page);
  await settled(page, 'v1');
  await page.evaluate(async () => Promise.all((await caches.keys()).map((k) => caches.delete(k))));
  await forgetHttpCache(page);
  site.version = null;
  await chooseExport(page);
  await expect(page.locator('.toast')).toContainText('Close Volti, open it again');
});

/*
 * Saying that a new version is ready. A window says it once, when nothing is in the way, and goes on offering
 * the version in the menu and on the welcome screen. Reload starts the window again as that version.
 */

/** A score open in a window that a worker of `version` opened, as on any day but the first. */
async function openOn(page: Page, site: Site, version: string, file?: string) {
  site.version = version;
  if (file) await openScore(page, file);
  else await page.goto('./');
  await settled(page, version);
  await page.reload();
  if (file) await ready(page);
  await listen(page);
}

/** Note every message the window shows from now on. */
async function listen(page: Page) {
  await page.waitForSelector('.toast', { state: 'attached' });
  await page.evaluate(() => {
    const w = window as unknown as { said: string[] };
    w.said = [];
    new MutationObserver((changes) => {
      for (const c of changes) c.addedNodes.forEach((n) => w.said.push(n.textContent ?? ''));
    }).observe(document.querySelector('.toast')!, { childList: true });
  });
}
/** How often it has said that a version is ready. */
const timesSaid = (page: Page) => page.evaluate((text) => (window as unknown as { said: string[] }).said.filter((said) => said.includes(text)).length, UPDATE_TEXT);

/** The host has a new version, and the browser fetches it as it does when a window opens. */
async function released(page: Page, site: Site, version: string) {
  site.version = version;
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration())!.update();
  });
  await settled(page, version);
}

/** What the worker answers the window: the version it runs, and the one the next opening gets. */
const versions = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = (e) => resolve(e.data);
        navigator.serviceWorker.controller!.postMessage({ volti: 'versions' }, [port2]);
      }),
  );

const said = (page: Page) => expect(toast(page)).toHaveText(`${UPDATE_TEXT}Reload`, { timeout: 15_000 });
/** Long enough for it to be said, were nothing in the way. */
const QUIET_MS = 3000;
const menuRow = (page: Page) => page.getByRole('menuitem', { name: 'Update Volti' });

/** Do what starts the window again, and wait until it has. */
async function startsAgain(page: Page, press: () => Promise<unknown>) {
  const opened = page.waitForEvent('domcontentloaded');
  await press();
  await opened;
  await page.waitForSelector('.stage .sheet[data-state="ready"], .welcome');
}

test('says that a new version is ready, and Reload starts it with the tabs and the page as they were', async ({ page, site }) => {
  await openOn(page, site, 'v2', SCORE);
  await turn(page, 'ArrowRight', '2');
  await turn(page, 'ArrowRight', '3');
  await showBars(page);
  await released(page, site, 'v3');
  expect(await versions(page)).toEqual({ own: cacheName('v2'), newest: cacheName('v3') });
  await said(page);
  expect(await runs(page)).toBe('v2');

  await startsAgain(page, () => toast(page).getByRole('button', { name: 'Reload' }).click());
  expect(await runs(page)).toBe('v3');
  expect(await versions(page)).toEqual({ own: cacheName('v3'), newest: cacheName('v3') });
  await onPage(page, '3');
  await expect(page.getByRole('tab')).toHaveText(['score']);
  // And that is that: the window runs the newest version.
  await listen(page);
  await page.waitForTimeout(QUIET_MS);
  expect(await timesSaid(page)).toBe(0);
  await openMenu(page);
  await expect(menuRow(page)).toHaveCount(0);
});

test('says it once, and goes on offering the new version at the top of the menu', async ({ page, site }) => {
  await openOn(page, site, 'v2', SCORE);
  await openMenu(page);
  await expect(menuRow(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await released(page, site, 'v3');
  await said(page);
  await expect(toast(page)).toBeEmpty({ timeout: 10_000 });
  await page.waitForTimeout(QUIET_MS);
  expect(await timesSaid(page)).toBe(1);

  // Opened with a key, the menu puts the focus on its first row as ever: a second press must not start the update.
  await page.getByRole('button', { name: 'View options and export' }).press('Enter');
  await expect(page.locator('.more-menu .menu-item').first()).toHaveText('Update VoltiA new version is ready');
  await expect(page.locator('.more-menu .menu-item:focus')).toHaveText('Find in this score');
  await startsAgain(page, () => menuRow(page).click());
  expect(await runs(page)).toBe('v3');
});

const BUSY: [when: string, start: (page: Page) => Promise<unknown>, end: (page: Page) => Promise<unknown>, file?: string][] = [
  [
    'under the performance lock',
    (page) => menuItem(page, 'Performance lock'),
    async (page) => {
      await page.locator('.lock-badge').hover();
      await page.mouse.down();
      await expect(page.locator('.lock-badge')).toHaveCount(0);
      await page.mouse.up();
    },
    SCORE,
  ],
  ['while annotating', (page) => take(page, 'p'), stopAnnotating, SCORE],
  ['while a panel is open', (page) => page.getByRole('button', { name: 'Library', exact: true }).click(), (page) => page.keyboard.press('Escape'), SCORE],
  ['while the bars are hidden and the music goes on', (page) => turn(page, 'ArrowRight', '2'), showBars, SCORE],
  [
    'during the tour',
    async (page) => {
      await menuItem(page, 'Tips');
      await page.getByRole('button', { name: 'Take the tour' }).click();
      await expect(page.locator('.tour-card')).toBeVisible();
      await ready(page);
    },
    (page) => page.getByRole('button', { name: 'End tour' }).click(),
    SCORE,
  ],
  [
    'while a PDF is being added',
    async (page) => {
      await addPdfs(page, fixture('locked-rc4'));
      await expect(page.getByRole('dialog', { name: 'Password needed' })).toBeVisible();
    },
    (page) => page.getByRole('button', { name: 'Do not add' }).click(),
  ],
];

for (const [when, start, end, file] of BUSY) {
  test(`does not say it ${when}, but afterwards`, async ({ page, site }) => {
    await openOn(page, site, 'v2', file);
    await start(page);
    await released(page, site, 'v3');
    await page.waitForTimeout(QUIET_MS);
    expect(await timesSaid(page)).toBe(0);
    await end(page);
    await said(page);
  });
}

test('Reload loses nothing: a line drawn a moment before is there afterwards', async ({ page, site }) => {
  await openOn(page, site, 'v2', SCORE);
  await released(page, site, 'v3');
  await said(page);
  await page.keyboard.press('p');
  await drag(page, [200, 400], [400, 420]);
  await startsAgain(page, () => toast(page).getByRole('button', { name: 'Reload' }).click());
  expect(await runs(page)).toBe('v3');
  await expect(page.locator('.stage .ink-main path')).toHaveCount(1);
  await expect.poll(async () => (await stored(page)).annotations.find((a) => a.page === 1)?.items.length ?? 0).toBe(1);
});

test('the update loses nothing either when the device was too full to store a line', async ({ page, site }) => {
  await openOn(page, site, 'v2', SCORE);
  await released(page, site, 'v3');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'annotations') throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await take(page, 'p');
  await drag(page, [200, 400], [400, 420]);
  await expect(toast(page)).toContainText('This device is full');
  expect((await stored(page)).annotations).toEqual([]);
  await startsAgain(page, () => menuItem(page, 'Update Volti'));
  expect(await runs(page)).toBe('v3');
  await expect(page.locator('.stage .ink-main path')).toHaveCount(1);
  await expect.poll(async () => (await stored(page)).annotations.find((a) => a.page === 1)?.items.length ?? 0).toBe(1);
});

test('a window left open looks for a new version when it is looked at again: once an hour at most, and never offline', async ({ page, context, site }) => {
  await openOn(page, site, 'v2', SCORE);
  await page.evaluate(() => {
    const w = window as unknown as { looked: number; later: number };
    w.looked = 0;
    w.later = 0;
    const update = ServiceWorkerRegistration.prototype.update;
    ServiceWorkerRegistration.prototype.update = function () {
      w.looked++;
      return update.call(this);
    };
    const now = Date.now;
    Date.now = () => now() + w.later;
  });
  /** The window is looked at again so many minutes later. Tells how often it has looked for a new version so far. */
  const lookedAt = (minutesLater: number) =>
    page.evaluate(async (ms) => {
      const w = window as unknown as { looked: number; later: number };
      w.later += ms;
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((resolve) => setTimeout(resolve, 300));
      return w.looked;
    }, minutesLater * 60_000);

  site.version = 'v3';
  expect(await lookedAt(59)).toBe(0);
  await context.setOffline(true);
  expect(await lookedAt(2)).toBe(0);
  await context.setOffline(false);
  expect(await lookedAt(0)).toBe(1);
  expect(await lookedAt(59)).toBe(1);
  await settled(page, 'v3');
  await said(page);

  // The host cannot be reached: nothing is said of that.
  site.version = null;
  await expect(toast(page)).toBeEmpty({ timeout: 10_000 });
  expect(await lookedAt(1)).toBe(2);
  await page.waitForTimeout(1000);
  await expect(toast(page)).toBeEmpty();
});

test('each open window says it, and one that starts again leaves the others their version', async ({ page, context, site }) => {
  await openOn(page, site, 'v2', SCORE);
  const other = await open(context);
  await released(page, site, 'v3');
  for (const window of [page, other]) {
    await window.bringToFront();
    await said(window);
  }
  await startsAgain(page, () => toast(page).getByRole('button', { name: 'Reload' }).click());
  expect(await runs(page)).toBe('v3');

  // The other goes on as it was, without the network, and still has the new version on offer.
  await forgetHttpCache(other);
  site.version = null;
  await other.bringToFront();
  expect(await runs(other)).toBe('v2');
  expect(await modelsOf(other)).toEqual(['v2', 'v2']);
  await exports(other);
  await expect(other.locator('.menu')).toHaveCount(0);
  await openMenu(other);
  await startsAgain(other, () => menuRow(other).click());
  expect(await runs(other)).toBe('v3');

  // A window opened now runs the newest version, and has nothing to say.
  const third = await open(context);
  await listen(third);
  expect(await runs(third)).toBe('v3');
  await third.waitForTimeout(QUIET_MS);
  expect(await timesSaid(third)).toBe(0);
  await openMenu(third);
  await expect(menuRow(third)).toHaveCount(0);
  await expect.poll(() => versionCaches(third)).toEqual([cacheName('v3')]);
});

test('a first visit is not an update, but a version that comes while its window is open is', async ({ page, site }) => {
  site.version = 'v2';
  await page.goto('./');
  await listen(page);
  await expect(page.getByRole('heading', { name: 'Nothing on the stand yet' })).toBeVisible();
  await settled(page, 'v2');
  await page.waitForTimeout(QUIET_MS);
  expect(await timesSaid(page)).toBe(0);
  await expect(page.locator('.welcome-update')).toHaveCount(0);

  await released(page, site, 'v3');
  await said(page);
});

test('a window that the first worker opened is told as well, and without a score the welcome screen offers the version', async ({ page, site }) => {
  await openOn(page, site, 'v1');
  await expect(page.locator('.welcome-update')).toHaveCount(0);
  await released(page, site, 'v2');
  await said(page);
  await expect(toast(page)).toBeEmpty({ timeout: 10_000 });
  await expect(page.locator('.welcome-update')).toHaveText('A new version is ready.Update Volti');
  await startsAgain(page, () => page.getByRole('button', { name: 'Update Volti' }).click());
  expect(await runs(page)).toBe('v2');
  await expect(page.getByRole('heading', { name: 'Nothing on the stand yet' })).toBeVisible();
  await expect(page.locator('.welcome-update')).toHaveCount(0);
});

test('the welcome screen with scores offers the new version too', async ({ page, site }) => {
  await openOn(page, site, 'v2', SCORE);
  await page.getByRole('button', { name: 'Close score' }).click();
  await expect(page.getByRole('heading', { name: 'Back to the music' })).toBeVisible();
  await released(page, site, 'v3');
  await said(page);
  await startsAgain(page, () => page.locator('.welcome-update button').click());
  expect(await runs(page)).toBe('v3');
});
