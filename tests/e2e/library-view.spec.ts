import type { Locator, Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { addPdfs, expect, LANDSCAPE, type MadeFile, PHONE, pressAndHold, ready, SCORE, showBars, test } from './helpers';

/** Parts of one piece, which differ only at the end of their names, with a short name and a very long one among them. */
const SHORT = 'Bach Air';
const VIOLA = 'Brahms Symphony 2 - Viola';
const LONG = 'Brahms Symphony No. 2 in D major, Op. 73 - Violoncello, with the bowings and fingerings of the leader';
const NAMES = [SHORT, VIOLA, 'Brahms Symphony 2 - Violin I', 'Brahms Symphony 2 - Violin II', LONG, 'Elgar Enigma Variations - Clarinet in B flat I'];

const library = (page: Page) => page.getByRole('complementary', { name: 'Library' });
const view = (page: Page, name: 'Covers' | 'List') => library(page).getByRole('radio', { name, exact: true });
const card = (page: Page, name: string) => library(page).locator('.cover-card', { has: page.getByRole('button', { name: `More for ${name}`, exact: true }) });
const row = (page: Page, name: string) => library(page).locator('.score-rows > .row', { has: page.getByRole('button', { name: `More for ${name}`, exact: true }) });
const details = (page: Page) => library(page).getByRole('button', { name: /^More for / });

async function openLibrary(page: Page) {
  await showBars(page);
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await expect(library(page)).toBeVisible();
  // The drawer slides in, and nothing can be measured until it has.
  await library(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
}

/** Start with the same music under each of these names, all open as tabs, and the library showing. */
async function openParts(page: Page) {
  const buffer = await readFile(SCORE);
  await page.goto('./');
  await addPdfs(page, NAMES.map((name): MadeFile => ({ name: `${name}.pdf`, mimeType: 'application/pdf', buffer })));
  await ready(page);
  await page.locator('.gesture-hint button').click();
  await expect(page.locator('.gesture-hint')).toHaveCount(0);
  await openLibrary(page);
  await expect(details(page)).toHaveCount(NAMES.length);
}

/** The choice of view as it is saved on the device, with the order of the scores. */
const storedChoice = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const q = indexedDB.open('leggio');
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error as Error);
    });
    const settings = await new Promise<{ libraryView?: string; librarySort?: string } | undefined>((resolve) => {
      const q = db.transaction('kv').objectStore('kv').get('settings');
      q.onsuccess = () => resolve(q.result as { libraryView?: string; librarySort?: string } | undefined);
    });
    db.close();
    return [settings?.libraryView, settings?.librarySort];
  });

/** Choose covers or the list, and wait until the choice is stored: a reload straight after a tap would be quicker than the storing. */
async function choose(page: Page, name: 'Covers' | 'List') {
  await view(page, name).click();
  await expect(view(page, name)).toBeChecked();
  await expect.poll(async () => (await storedChoice(page))[0]).toBe(name.toLowerCase());
}

/** How many lines of a name show, and whether there is more of it than that. */
const shown = (title: Locator) => title.evaluate((el) => ({ lines: Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)), cut: el.scrollHeight > el.clientHeight + 1 }));

/** The controls that a finger would miss: a square of 40 px in their middle, with its corners a little rounded, is not all theirs. */
const cramped = (controls: Locator) =>
  controls.evaluateAll((all) => {
    const missed = all.filter((el) => {
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const points = [[-19.5, 0], [19.5, 0], [0, -19.5], [0, 19.5], [-16, -16], [16, -16], [-16, 16], [16, 16]];
      return !points.every(([dx, dy]) => el.contains(document.elementFromPoint(x + dx, y + dy)));
    });
    return { some: all.length > 0, missed: missed.map((el) => el.getAttribute('aria-label')) };
  });

/**
 * What is wrong with the layout of the library, in words. Nothing may run out of the drawer or under its neighbour,
 * and no text may be cut but a name in the grid after its three lines, and a composer there at the end of its line.
 */
const untidy = (page: Page) =>
  library(page).evaluate((drawer) => {
    const wrong: string[] = [];
    const all = (selector: string) => [...drawer.querySelectorAll<HTMLElement>(selector)].filter((el) => el.getClientRects().length);
    const box = (el: Element) => el.getBoundingClientRect();
    const label = (el: Element) => `${el.className} “${(el.getAttribute('aria-label') ?? el.textContent ?? '').slice(0, 40)}”`;
    const inside = (el: Element, outer: Element, what: string) => {
      const [a, b] = [box(el), box(outer)];
      if (a.left < b.left - 0.5 || a.right > b.right + 0.5) wrong.push(`${label(el)} runs out of ${what}`);
    };
    /** Where the words themselves are, which can be outside the box of what holds them. */
    const words = (el: Element) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect();
    };

    const body = drawer.querySelector('.drawer-body')!;
    if (body.scrollWidth > body.clientWidth) wrong.push('the library scrolls sideways');
    for (const el of all('button, select, input, .search')) inside(el, drawer, 'the drawer');

    // The search box, the order and the choice of view: all there, none on top of another, none squeezed.
    const tools = all('.search-row .search, .search-row select, .search-row .view-toggle');
    if (tools.length !== 3) wrong.push('the search box, the order or the choice of view is missing');
    for (const el of tools) inside(el, body, 'the row of the search box');
    tools.forEach((a, i) =>
      tools.slice(i + 1).forEach((b) => {
        const [p, q] = [box(a), box(b)];
        if (p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom) wrong.push(`${label(a)} is on top of ${label(b)}`);
      }),
    );
    for (const el of all('.search-row select') as HTMLSelectElement[]) {
      // The order chosen, written out beside the menu in the same letters, to see what room it needs.
      const text = document.createElement('span');
      text.textContent = el.selectedOptions[0].textContent;
      text.style.cssText = `position: absolute; visibility: hidden; white-space: nowrap; font: ${getComputedStyle(el).font}; letter-spacing: ${getComputedStyle(el).letterSpacing}`;
      el.after(text);
      if (el.clientWidth < text.getBoundingClientRect().width + 24) wrong.push('the order is cut');
      text.remove();
    }
    for (const el of all('.search-row .search')) if (box(el).width < 150) wrong.push('the search box is squeezed');

    for (const card of all('.cover-card:not(.is-editing)')) {
      const title = card.querySelector('.cover-title')!;
      const sub = card.querySelector('.cover-sub')!;
      const more = card.querySelector('.score-more')!;
      inside(title, card, 'its card');
      inside(sub, card, 'its card');
      if (title.scrollWidth > title.clientWidth) wrong.push(`${label(title)} is cut at the side`);
      if (/^\d+ pages?$/.test(sub.textContent ?? '') && sub.scrollWidth > sub.clientWidth) wrong.push(`${label(sub)} is cut`);
      // The words stop short of the three dots.
      const dots = box(more.querySelector('svg')!);
      if (words(title).right > dots.left) wrong.push(`${label(title)} runs under its button`);
      if (box(sub).top < box(title).bottom - 0.5) wrong.push(`${label(sub)} is on top of its name`);
    }

    for (const row of all('.score-rows > .row:not(.is-editing)')) {
      const main = row.querySelector('.row-main')!;
      const title = row.querySelector('.row-title')!;
      const sub = row.querySelector('.row-sub')!;
      const more = row.querySelector('.score-more')!;
      const cover = row.querySelector('.cover')!;
      inside(main, row, 'its row');
      inside(more, row, 'its row');
      if (title.scrollWidth > title.clientWidth || title.scrollHeight > title.clientHeight + 1) wrong.push(`${label(title)} is cut`);
      for (const text of [words(title), words(sub)]) {
        if (text.right > box(more).left + 0.5) wrong.push(`${label(title)} runs under its button`);
        if (text.left < box(cover).right) wrong.push(`${label(title)} runs under its cover`);
        if (text.top < box(row).top || text.bottom > box(row).bottom) wrong.push(`${label(title)} runs out of its row`);
      }
      if (words(sub).top < words(title).bottom - 0.5) wrong.push(`${label(sub)} is on top of its name`);
      if (box(cover).width < 30 || box(cover).height < 40) wrong.push(`${label(title)} has no cover to speak of`);
    }
    return wrong;
  });

/** Each row of covers: how many cards it has, and at how many different heights their covers, buttons and last lines begin. */
const gridRows = (page: Page) =>
  library(page)
    .locator('.cover-card')
    .evaluateAll((cards) => {
      const top = (el: Element) => Math.round(el.getBoundingClientRect().top);
      const rows = new Map<number, Element[]>();
      for (const card of cards) rows.set(top(card), [...(rows.get(top(card)) ?? []), card]);
      const different = (row: Element[], measure: (card: Element) => number) => new Set(row.map(measure)).size;
      return [...rows.values()].map((row) => ({
        cards: row.length,
        covers: different(row, (c) => top(c.querySelector('.cover')!)),
        buttons: different(row, (c) => top(c.querySelector('.score-more')!)),
        subs: different(row, (c) => top(c.querySelector('.cover-sub')!)),
        // How many different heights the names in it have.
        names: different(row, (c) => Math.round(c.querySelector('.cover-title')!.getBoundingClientRect().height)),
      }));
    });

test.describe('on a tablet', () => {
  test.beforeEach(({ page }) => openParts(page));

  test('a name has three lines in the grid before it is cut, and can still be read in full', async ({ page, cdp }) => {
    await expect(view(page, 'Covers')).toBeChecked();
    const title = card(page, LONG).locator('.cover-title');
    expect(await shown(title)).toEqual({ lines: 3, cut: true });
    expect(await shown(card(page, SHORT).locator('.cover-title'))).toEqual({ lines: 1, cut: false });
    // To a screen reader the buttons say all of it, and so does a finger held on the name.
    await expect(library(page).getByRole('button', { name: `Open ${LONG}, already open`, exact: true })).toBeVisible();
    await title.scrollIntoViewIfNeeded();
    const box = (await title.boundingBox())!;
    await pressAndHold(page, cdp, [box.x + box.width / 2, box.y + box.height / 2]);
    await expect(page.getByRole('tooltip')).toHaveText(LONG);
    expect(await untidy(page)).toEqual([]);
  });

  test('covers, buttons and last lines stay level along a row, whatever the length of the names', async ({ page }) => {
    const rows = await gridRows(page);
    // Four to a row here, and the first row has a name of one line beside longer ones.
    expect(rows.map((r) => r.cards)).toEqual([4, 2]);
    expect(rows[0].names).toBeGreaterThan(1);
    for (const r of rows) expect([r.covers, r.buttons, r.subs]).toEqual([1, 1, 1]);
  });

  test('the list shows every name in full, with the composer, the pages and what is open', async ({ page }) => {
    // Close the tab in front, so that one score is not open.
    await page.getByRole('button', { name: 'Close library' }).click();
    const closed = (await page.locator('.tab.is-active .tab-main').textContent())!;
    await page.locator('.tab.is-active .tab-close').click();
    await expect(page.locator('.tab')).toHaveCount(NAMES.length - 1);
    await openLibrary(page);

    await view(page, 'List').click();
    await expect(view(page, 'List')).toBeChecked();
    await expect(library(page).locator('.covers')).toHaveCount(0);
    await expect(library(page).locator('.score-rows > .row')).toHaveCount(NAMES.length);
    for (const name of NAMES) {
      await expect(row(page, name).locator('.row-title')).toHaveText(name);
      await expect(row(page, name).locator('.row-sub')).toContainText('24 pages');
      await expect(row(page, name).getByText('Open', { exact: true })).toHaveCount(name === closed ? 0 : 1);
      await expect(library(page).getByRole('button', { name: `Open ${name}${name === closed ? '' : ', already open'}`, exact: true })).toBeVisible();
    }
    // The long name takes the lines it needs.
    expect((await shown(row(page, LONG).locator('.row-title'))).lines).toBeGreaterThan(1);
    expect(await untidy(page)).toEqual([]);

    // The three dots lead to the same details as in the grid.
    await row(page, SHORT).getByRole('button', { name: `More for ${SHORT}` }).click();
    await library(page).getByRole('menuitem', { name: /^Edit details/ }).click();
    await library(page).getByLabel('Title').fill('Bach Air on the G string');
    await library(page).getByLabel('Composer').fill('J. S. Bach');
    await library(page).getByLabel('Add to a new folder').fill('Strings');
    await library(page).getByRole('button', { name: 'Save', exact: true }).click();
    const renamed = row(page, 'Bach Air on the G string');
    await expect(renamed.locator('.row-title')).toHaveText('Bach Air on the G string');
    await expect(renamed.locator('.row-sub')).toContainText('J. S. Bach, 24 pages');
    expect(await untidy(page)).toEqual([]);

    // A folder shows its scores the same way, and has the choice too.
    await library(page).getByRole('button', { name: 'Strings, 1 score' }).click();
    await expect(library(page).locator('.score-rows > .row')).toHaveCount(1);
    expect(await untidy(page)).toEqual([]);
    await view(page, 'Covers').click();
    await expect(library(page).locator('.cover-card')).toHaveCount(1);
    await expect(library(page).locator('.score-rows')).toHaveCount(0);
  });

  test('the choice between covers and a list is remembered', async ({ page }) => {
    await choose(page, 'List');
    await page.reload();
    await ready(page);
    await openLibrary(page);
    await expect(view(page, 'List')).toBeChecked();
    await expect(library(page).locator('.score-rows > .row')).toHaveCount(NAMES.length);
    await choose(page, 'Covers');
    await page.reload();
    await ready(page);
    await openLibrary(page);
    await expect(view(page, 'Covers')).toBeChecked();
    await expect(library(page).locator('.cover-card')).toHaveCount(NAMES.length);
  });

  test('settings saved before there was a list still load, and show covers', async ({ page }) => {
    await library(page).getByLabel('Sort scores').selectOption('added');
    await choose(page, 'List');
    expect(await storedChoice(page)).toEqual(['list', 'added']);
    // As an older version left them: without the choice of view.
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const q = indexedDB.open('leggio');
        q.onsuccess = () => resolve(q.result);
        q.onerror = () => reject(q.error as Error);
      });
      const store = db.transaction('kv', 'readwrite').objectStore('kv');
      const settings = await new Promise<Record<string, unknown>>((resolve) => {
        const q = store.get('settings');
        q.onsuccess = () => resolve(q.result as Record<string, unknown>);
      });
      delete settings.libraryView;
      await new Promise((resolve) => (store.put(settings, 'settings').onsuccess = resolve));
      db.close();
    });
    expect(await storedChoice(page)).toEqual([undefined, 'added']);
    await page.reload();
    await ready(page);
    await openLibrary(page);
    await expect(view(page, 'Covers')).toBeChecked();
    await expect(library(page).locator('.cover-card')).toHaveCount(NAMES.length);
    await expect(library(page).getByLabel('Sort scores')).toHaveValue('added');
  });

  test('a score opens from the list', async ({ page }) => {
    await view(page, 'List').click();
    await expect(page.locator('.tab.is-active')).not.toHaveText(VIOLA);
    await row(page, VIOLA).locator('.row-title').click();
    await expect(library(page)).toHaveCount(0);
    await expect(page.locator('.tab.is-active')).toHaveText(VIOLA);
    await ready(page);
  });

  test('the three dots open a menu by the score, which Escape and a tap elsewhere close', async ({ page }) => {
    const menu = library(page).getByRole('menu');
    const inScreen = async () => {
      const box = (await menu.boundingBox())!;
      const { width, height } = page.viewportSize()!;
      return box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height;
    };
    for (const mode of ['Covers', 'List'] as const) {
      await view(page, mode).click();
      for (const name of [NAMES[0], NAMES.at(-1)!]) {
        const dots = library(page).getByRole('button', { name: `More for ${name}`, exact: true });
        await dots.scrollIntoViewIfNeeded();
        await dots.click();
        // Nothing is edited yet: the menu says what there is to do.
        await expect(menu).toHaveAccessibleName(`More for ${name}`);
        await expect(menu.getByRole('menuitem')).toHaveText([/^Edit details/, /^Replace the PDF…/, 'Delete']);
        await expect(library(page).getByLabel('Title')).toHaveCount(0);
        await expect(dots).toHaveAttribute('aria-expanded', 'true');
        expect(await inScreen()).toBe(true);
        await page.keyboard.press('Escape');
        await expect(menu).toHaveCount(0);
        // Escape closed the menu and not the library behind it.
        await expect(library(page)).toBeVisible();
      }
    }

    // A tap beside the menu closes it too, and does nothing else.
    await details(page).first().click();
    await expect(menu).toBeVisible();
    await page.mouse.click(700, 900);
    await expect(menu).toHaveCount(0);
    await expect(library(page)).toBeVisible();

    // With the keys: Enter on the dots opens it with the first row in focus, and the arrows move through it.
    await details(page).first().focus();
    await page.keyboard.press('Enter');
    await expect(menu.getByRole('menuitem', { name: /^Edit details/ })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(menu.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(details(page).first()).toBeFocused();

    // Delete, from the menu.
    await details(page).first().click();
    await menu.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page.locator('.toast')).toContainText('Deleted');
    await expect(details(page)).toHaveCount(NAMES.length - 1);
  });

  test('Replace the PDF in the menu asks for the file first, and opens nothing when none is chosen', async ({ page }) => {
    const chooser = page.waitForEvent('filechooser');
    await details(page).first().click();
    await library(page).getByRole('menuitem', { name: /^Replace the PDF…/ }).click();
    await (await chooser).setFiles([]);
    await expect(library(page).getByRole('menu')).toHaveCount(0);
    await expect(library(page).getByLabel('Title')).toHaveCount(0);
  });

  test('a finger can hit the three dots of every score, and the choice of view', async ({ page }) => {
    for (const name of ['Covers', 'List'] as const) {
      await view(page, name).click();
      await expect(view(page, name)).toBeChecked();
      for (const button of await details(page).all()) {
        const box = (await button.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(40);
      }
      expect(await cramped(details(page))).toEqual({ some: true, missed: [] });
      expect(await cramped(library(page).locator('.search-row').locator('button, select, input'))).toEqual({ some: true, missed: [] });
    }
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });
  test.beforeEach(({ page }) => openParts(page));

  test('the covers are two to a row, and the search box has a line to itself', async ({ page }) => {
    const rows = await gridRows(page);
    expect(rows.map((r) => r.cards)).toEqual([2, 2, 2]);
    for (const r of rows) expect([r.covers, r.buttons, r.subs]).toEqual([1, 1, 1]);
    expect(await untidy(page)).toEqual([]);
    const top = async (part: string) => (await library(page).locator(`.search-row ${part}`).boundingBox())!.y;
    expect(await top('select')).toBeGreaterThan(await top('.search'));
    expect(Math.abs((await top('select')) - (await top('.view-toggle')))).toBeLessThan(2);
    for (const name of ['Covers', 'List'] as const) await expect(view(page, name)).toBeInViewport({ ratio: 1 });
  });

  test('the list fits, with every name in full', async ({ page }) => {
    await view(page, 'List').click();
    await expect(library(page).locator('.score-rows > .row')).toHaveCount(NAMES.length);
    for (const name of NAMES) await expect(row(page, name).locator('.row-title')).toHaveText(name);
    expect(await untidy(page)).toEqual([]);
    expect(await cramped(details(page))).toEqual({ some: true, missed: [] });
    await row(page, LONG).locator('.row-title').click();
    await expect(page.locator('.tab.is-active')).toHaveText(LONG);
  });
});

for (const [held, viewport] of [['a tablet held upright', undefined], ['a tablet on its side', LANDSCAPE], ['a phone', PHONE]] as const) {
  test.describe(`with a font that is wider than most, on ${held}`, () => {
    if (viewport) test.use({ viewport });

    test('nothing in the grid or the list runs over or is cut off', async ({ page }) => {
      await openParts(page);
      // Every device has its own font. This makes any of them about as wide as the widest.
      await page.addStyleTag({ content: '.drawer-library { letter-spacing: 0.08em }' });
      expect(await untidy(page)).toEqual([]);
      for (const r of await gridRows(page)) expect([r.covers, r.buttons, r.subs]).toEqual([1, 1, 1]);
      expect(await cramped(details(page))).toEqual({ some: true, missed: [] });

      await view(page, 'List').click();
      await expect(library(page).locator('.score-rows > .row')).toHaveCount(NAMES.length);
      expect(await untidy(page)).toEqual([]);
      expect(await cramped(details(page))).toEqual({ some: true, missed: [] });

      // The details of a score, in its place in the list.
      await details(page).first().click();
      await library(page).getByRole('menuitem', { name: /^Edit details/ }).click();
      await expect(library(page).getByLabel('Title')).toBeVisible();
      expect(await untidy(page)).toEqual([]);
    });
  });
}
