import type { BrowserContext, Page } from '@playwright/test';
import { appendFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { writeServiceWorker } from '../../vite.config';
import { SCORE, test as base, expect, openScore, ready, stored } from './helpers';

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
