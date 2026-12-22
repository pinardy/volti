import type { Page } from '@playwright/test';
import { chooseSetting, expect, fixture, LANDSCAPE, onPage, openScore, PHONE, pressAndHold, ready, showBars, stopAnnotating, take, test, toast, toggleSetting, turn } from './helpers';

const back = (page: Page) => page.locator('.way-back');
/** The button, by the name a screen reader gives it. */
const backTo = (page: Page, n: number) => page.getByRole('button', { name: `Back to page ${n}`, exact: true });
const pageCount = (page: Page) => page.locator('.page-count');

/** Go to a bar, a letter or a page by name. */
async function goTo(page: Page, query: string) {
  await page.keyboard.press('g');
  const drawer = page.getByRole('complementary', { name: 'Go to a bar or letter' });
  // The box takes the keyboard by itself only once bars are marked.
  await drawer.getByRole('textbox').fill(query);
  await drawer.getByRole('textbox').press('Enter');
  await expect(drawer).toHaveCount(0);
}

/** Tells whether the button and something else on screen lie over one another. Asked until it is so: what comes up slides into place. */
const overlaps = (page: Page, other: string) =>
  page.evaluate((other) => {
    const a = document.querySelector('.way-back')!.getBoundingClientRect();
    return [...document.querySelectorAll(other)].some((el) => {
      const b = el.getBoundingClientRect();
      return b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    });
  }, other);

/** The button is on the screen whole, with nothing over it. */
const inReach = (page: Page) =>
  page.evaluate(() => {
    const r = document.querySelector('.way-back')!.getBoundingClientRect();
    const whole = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    return whole && !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.way-back');
  });

async function lock(page: Page) {
  await showBars(page);
  await page.getByRole('button', { name: /^Performance lock/ }).hover();
  await page.mouse.down();
  await expect(page.locator('.app.is-locked')).toHaveCount(1);
  await page.mouse.up();
}

async function unlock(page: Page) {
  await page.locator('.lock-badge').hover();
  await page.mouse.down();
  await expect(page.locator('.app.is-locked')).toHaveCount(0);
  await page.mouse.up();
}

test.describe('on one page at a time', () => {
  test.beforeEach(({ page }) => openScore(page));

  test('End and Home leave a way back, which returns and then goes', async ({ page }) => {
    await turn(page, 'ArrowRight', '2');
    await turn(page, 'ArrowRight', '3');
    await expect(back(page)).toHaveCount(0);
    await turn(page, 'End', '24');
    await expect(backTo(page, 3)).toBeVisible();
    await backTo(page, 3).click();
    await onPage(page, '3');
    await expect(back(page)).toHaveCount(0);
    await turn(page, 'Home', '1');
    await expect(backTo(page, 3)).toBeVisible();
  });

  test('it is big enough for a finger, also with the bars hidden', async ({ page }) => {
    await turn(page, 'End', '24');
    const box = (await back(page).boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(40);
    expect(box.height).toBeGreaterThanOrEqual(40);
    await expect.poll(() => overlaps(page, '.bottombar')).toBe(false);
    await page.mouse.click(410, 600);
    await expect(page.locator('.app.bars-off')).toHaveCount(1);
    await expect(back(page)).toBeVisible();
    await expect.poll(() => inReach(page)).toBe(true);
    await page.touchscreen.tap(60, 1150);
    await onPage(page, '1');
    await expect(back(page)).toHaveCount(0);
  });

  test('going to a page by name leaves a way back, unless that page is the one on screen', async ({ page }) => {
    await goTo(page, 'page 1');
    await expect(back(page)).toHaveCount(0);
    await goTo(page, 'page 9');
    await onPage(page, '9');
    await expect(backTo(page, 1)).toBeVisible();
  });

  test('going to a letter leaves a way back', async ({ page }) => {
    await take(page, 'm');
    await page.mouse.click(300, 300);
    await page.keyboard.type('a');
    await page.keyboard.press('Enter');
    await stopAnnotating(page);
    for (const n of [2, 3, 4]) await turn(page, 'ArrowRight', String(n));
    await goTo(page, 'a');
    await onPage(page, '1');
    await backTo(page, 4).click();
    await onPage(page, '4');
  });

  test('a result of Find leaves a way back', async ({ page }) => {
    await page.keyboard.press('Control+f');
    await page.getByRole('searchbox', { name: 'Find in this score' }).fill('suite no. 5');
    await page.locator('.drawer .row').first().getByRole('button').click();
    await onPage(page, '5');
    await page.keyboard.press('Escape');
    await backTo(page, 1).click();
    await onPage(page, '1');
  });

  test('a bookmark leaves a way back', async ({ page }) => {
    await turn(page, 'ArrowRight', '2');
    await showBars(page);
    await page.getByRole('button', { name: 'Bookmarks and jump links' }).click();
    await page.getByRole('button', { name: 'Bookmark page 2' }).click();
    await page.keyboard.press('Escape');
    for (const n of [3, 4, 5]) await turn(page, 'ArrowRight', String(n));
    await showBars(page);
    await page.getByRole('button', { name: 'Bookmarks and jump links' }).click();
    await page.locator('.drawer .row-main', { hasText: 'Page 2' }).click();
    await onPage(page, '2');
    await backTo(page, 5).click();
    await onPage(page, '5');
  });

  test('a jump link on the page leaves a way back, but not under the performance lock', async ({ page }) => {
    await take(page, 'k');
    await page.mouse.click(300, 300);
    await expect(page.locator('.banner')).toBeVisible();
    for (const n of [2, 3, 4, 5]) await turn(page, 'ArrowRight', String(n));
    await page.mouse.click(300, 300);
    await expect(toast(page)).toContainText('Jump link added: page 1 to page 5');
    await stopAnnotating(page);
    for (const n of [4, 3, 2, 1]) await turn(page, 'ArrowLeft', String(n));
    await expect(back(page)).toHaveCount(0);
    await page.mouse.click(300, 300);
    await onPage(page, '5');
    await backTo(page, 1).click();
    await onPage(page, '1');

    // A way back that is on offer goes when the screen is locked.
    await page.mouse.click(300, 300);
    await onPage(page, '5');
    await expect(backTo(page, 1)).toBeVisible();
    await lock(page);
    await expect(back(page)).toHaveCount(0);
    // Locked, a jump link is part of the piece.
    for (const n of [4, 3, 2, 1]) await turn(page, 'ArrowLeft', String(n));
    await page.mouse.click(300, 300);
    await onPage(page, '5');
    await expect(back(page)).toHaveCount(0);
    await unlock(page);
    await expect(back(page)).toHaveCount(0);
  });

  test('a page chosen in the page grid leaves a way back', async ({ page }) => {
    await pageCount(page).click();
    await page.locator('.overview').getByRole('button', { name: 'Page 12', exact: true }).click();
    await onPage(page, '12');
    await backTo(page, 1).click();
    await onPage(page, '1');
  });

  test('an item in the To practise list leaves a way back', async ({ page, cdp }) => {
    await pressAndHold(page, cdp, [300, 500]);
    await expect(page.locator('.stage .flag')).toHaveCount(1);
    for (const n of [2, 3, 4]) await turn(page, 'ArrowRight', String(n));
    await showBars(page);
    await page.getByRole('button', { name: 'To practise' }).click();
    await page.getByRole('complementary', { name: 'To practise' }).locator('.row-main').click();
    await onPage(page, '1');
    await backTo(page, 4).click();
    await onPage(page, '4');
  });

  test('letting go of the page slider leaves a way back; its arrow keys turn pages and leave none', async ({ page }) => {
    const slider = page.locator('.page-slider');
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await onPage(page, '2');
    await page.keyboard.press('ArrowRight');
    await onPage(page, '3');
    await expect(back(page)).toHaveCount(0);
    const box = (await slider.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 5 });
    // Nothing has happened yet: the page turns when the slider is let go.
    await expect(back(page)).toHaveCount(0);
    await page.mouse.up();
    await expect.poll(() => slider.inputValue().then(Number)).toBeGreaterThan(12);
    await backTo(page, 3).click();
    await onPage(page, '3');
  });

  test('it returns to a page that was half turned', async ({ page }) => {
    await toggleSetting(page, 'Half-page turns');
    await turn(page, 'ArrowRight', '1,2');
    await turn(page, 'ArrowRight', '2');
    await turn(page, 'ArrowRight', '2,3');
    await expect(pageCount(page)).toContainText('2½');
    await turn(page, 'End', '24');
    await backTo(page, 2).click();
    await onPage(page, '2,3');
    await expect(pageCount(page)).toContainText('2½');
  });

  test('further jumps keep leading back to where you were', async ({ page }) => {
    await turn(page, 'ArrowRight', '2');
    await turn(page, 'End', '24');
    await goTo(page, 'page 10');
    await onPage(page, '10');
    await turn(page, 'ArrowRight', '11');
    await goTo(page, 'page 18');
    await onPage(page, '18');
    await expect(back(page)).toHaveText('Back to page 2');
    await back(page).click();
    await onPage(page, '2');
    await expect(back(page)).toHaveCount(0);
  });

  test('a jump that lands where you were takes it away', async ({ page }) => {
    await turn(page, 'End', '24');
    await expect(backTo(page, 1)).toBeVisible();
    await turn(page, 'Home', '1');
    await expect(back(page)).toHaveCount(0);
  });

  test('it goes once you have turned two pages on, either way', async ({ page }) => {
    await goTo(page, 'page 10');
    await onPage(page, '10');
    await turn(page, 'ArrowRight', '11');
    await expect(backTo(page, 1)).toBeVisible();
    await turn(page, 'ArrowLeft', '10');
    await turn(page, 'ArrowLeft', '9');
    await expect(backTo(page, 1)).toBeVisible();
    await turn(page, 'ArrowLeft', '8');
    await expect(back(page)).toHaveCount(0);

    await goTo(page, 'page 10');
    await onPage(page, '10');
    await expect(backTo(page, 8)).toBeVisible();
    await turn(page, 'ArrowRight', '11');
    await turn(page, 'ArrowRight', '12');
    await expect(back(page)).toHaveCount(0);
  });

  test('it goes when you turn back to where you were yourself', async ({ page }) => {
    await goTo(page, 'page 2');
    await onPage(page, '2');
    await expect(backTo(page, 1)).toBeVisible();
    await turn(page, 'ArrowLeft', '1');
    await expect(back(page)).toHaveCount(0);
  });

  test('it goes with another score on screen, and when the score is closed', async ({ page }) => {
    await turn(page, 'End', '24');
    await expect(backTo(page, 1)).toBeVisible();
    await showBars(page);
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.locator('.drawer').getByRole('button', { name: /Add PDFs/ }).click();
    await (await chooser).setFiles(fixture('owner-only'));
    await expect(page.locator('.tab.is-active')).toHaveText('owner only');
    await expect(back(page)).toHaveCount(0);
    await page.keyboard.press('[');
    await expect(page.locator('.tab.is-active')).toHaveText('score');
    await onPage(page, '24');
    await expect(back(page)).toHaveCount(0);

    await turn(page, 'Home', '1');
    await expect(backTo(page, 24)).toBeVisible();
    await showBars(page);
    await page.getByRole('button', { name: 'Close score' }).click();
    await expect(page.locator('.tab.is-active')).toHaveText('owner only');
    await expect(back(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Close owner only' }).click();
    await expect(page.locator('.tab')).toHaveCount(0);
    await expect(back(page)).toHaveCount(0);
  });

  test('it is for this visit only', async ({ page }) => {
    await turn(page, 'End', '24');
    await expect(backTo(page, 1)).toBeVisible();
    await page.reload();
    await ready(page);
    await onPage(page, '24');
    await expect(back(page)).toHaveCount(0);
  });

  test('the tour shows none, and leaves none behind', async ({ page }) => {
    await turn(page, 'End', '24');
    await expect(backTo(page, 1)).toBeVisible();
    await page.keyboard.press('?');
    await page.getByRole('button', { name: 'Take the tour' }).click();
    await expect(page.locator('.tour-card')).toBeVisible();
    await expect(page.locator('.tab.is-active')).toHaveText('A sample for the stand');
    await ready(page);
    await page.keyboard.press('End');
    await expect.poll(() => pageCount(page).textContent()).not.toMatch(/^1 /);
    await expect(back(page)).toHaveCount(0);
    await page.locator('.tour-card').getByRole('button', { name: 'End tour' }).click();
    await expect(page.locator('.tour-card')).toHaveCount(0);
    await expect(back(page)).toHaveCount(0);
    // With the tour over, the sample is a score like any other.
    await page.keyboard.press('Home');
    await expect(back(page)).toBeVisible();
  });

  test('the tools at the bottom or the left edge, and the practice tools, do not have it under them', async ({ page }) => {
    await turn(page, 'End', '24');
    await take(page, 'p');
    await expect(back(page)).toBeVisible();
    await expect.poll(() => overlaps(page, '.palette')).toBe(false);
    await expect.poll(() => inReach(page)).toBe(true);
    // What a tool says about itself, and its options, are above the palette. The button is above them.
    await page.getByRole('button', { name: 'More tools and palette options' }).click();
    await page.locator('.tool-tile', { hasText: 'Turn early' }).click();
    await expect(page.locator('.annotate-hint')).toBeVisible();
    await expect.poll(() => overlaps(page, '.palette-side > *')).toBe(false);
    await take(page, 's');
    await expect(page.locator('.palette-side .tray')).toBeVisible();
    await expect.poll(() => overlaps(page, '.palette-side > *')).toBe(false);
    await expect.poll(() => inReach(page)).toBe(true);
    await page.getByRole('button', { name: 'More tools and palette options' }).click();
    await page.getByRole('radio', { name: 'Left', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.palette-wrap.dock-left')).toBeVisible();
    await expect(page.locator('.pop')).toHaveCount(0);
    for (const other of ['.palette', '.palette-side > *']) await expect.poll(() => overlaps(page, other), other).toBe(false);
    await expect.poll(() => inReach(page)).toBe(true);
    await stopAnnotating(page);

    await showBars(page);
    await page.getByRole('button', { name: 'Metronome and tuner' }).click();
    const card = page.locator('.tools-card');
    await expect(card).toBeVisible();
    await expect.poll(() => overlaps(page, '.tools-card')).toBe(false);
    await expect.poll(() => inReach(page)).toBe(true);
    // The card changes its height with what it shows.
    await card.getByRole('tab', { name: 'Drone' }).click();
    await expect.poll(() => overlaps(page, '.tools-card')).toBe(false);
    await card.getByRole('tab', { name: 'Metronome' }).click();
    await card.getByRole('button', { name: 'Start' }).click();
    await page.getByRole('button', { name: 'Close metronome and tuner' }).click();
    await expect(page.locator('.beat-strip')).toBeVisible();
    await expect.poll(() => overlaps(page, '.beat-strip')).toBe(false);
    await expect.poll(() => inReach(page)).toBe(true);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });
  test.beforeEach(({ page }) => openScore(page));

  test('a message lies above it, not across it', async ({ page }) => {
    await turn(page, 'End', '24');
    await expect(backTo(page, 1)).toBeVisible();
    await showBars(page);
    await page.locator('.lock-btn').click();
    await expect(toast(page)).toContainText('Press and hold the lock');
    await expect.poll(() => overlaps(page, '.toast span')).toBe(false);
    await expect.poll(() => overlaps(page, '.bottombar')).toBe(false);
    await expect.poll(() => inReach(page)).toBe(true);
    // With the bars gone the button is in the corner and the message stays clear of it.
    await page.mouse.click(195, 300);
    await expect(page.locator('.app.bars-off')).toHaveCount(1);
    await expect(toast(page)).toContainText('Press and hold the lock');
    await expect.poll(() => overlaps(page, '.toast span')).toBe(false);
    await expect.poll(() => inReach(page)).toBe(true);
  });

  test('the tools along the bottom edge and a message both leave it free', async ({ page }) => {
    await toggleSetting(page, 'Hide the bars when you turn');
    await turn(page, 'End', '24');
    await take(page, 'p');
    await page.locator('.lock-btn').click();
    await expect(toast(page)).toContainText('Press and hold the lock');
    for (const other of ['.palette', '.palette-side > *', '.toast span', '.bottombar']) await expect.poll(() => overlaps(page, other), other).toBe(false);
    await expect.poll(() => inReach(page)).toBe(true);
  });

  test('in the scrolling layout it is clear of the auto-scroll controls', async ({ page }) => {
    await chooseSetting(page, 'Layout', 'Scroll');
    await expect(page.locator('.scroller .sheet[data-state="ready"]').first()).toBeVisible();
    await page.keyboard.press('End');
    await expect(backTo(page, 1)).toBeVisible();
    await expect.poll(() => overlaps(page, '.autoscroll')).toBe(false);
    await expect.poll(() => inReach(page)).toBe(true);
  });
});

test.describe('in the scrolling layout', () => {
  /** The page the layout counts as the one being read. */
  const reading = async (page: Page) => parseInt((await pageCount(page).textContent()) ?? '', 10);
  const scrollBy = (page: Page, pages: number) =>
    page.locator('.scroller').evaluate((el, pages) => {
      const leaf = el.querySelector<HTMLElement>('.scroll-leaf')!;
      el.scrollTop += pages * (leaf.offsetHeight + 14);
    }, pages);

  test.beforeEach(async ({ page }) => {
    await openScore(page);
    await chooseSetting(page, 'Layout', 'Scroll');
    await expect(page.locator('.scroller .sheet[data-state="ready"]').first()).toBeVisible();
  });

  test('it returns to the page that was being read', async ({ page }) => {
    await scrollBy(page, 3.5);
    await expect.poll(() => reading(page)).toBe(4);
    await expect(back(page)).toHaveCount(0);
    await page.keyboard.press('End');
    await expect.poll(() => reading(page)).toBeGreaterThan(20);
    await backTo(page, 4).click();
    await expect.poll(() => reading(page)).toBe(4);
    await expect(page.locator('.scroller .sheet[data-page="4"]')).toBeInViewport();
    await expect(back(page)).toHaveCount(0);
  });

  test('it goes once two pages have scrolled by', async ({ page }) => {
    await goTo(page, 'page 10');
    await expect.poll(() => reading(page)).toBe(10);
    await expect(backTo(page, 1)).toBeVisible();
    await scrollBy(page, 1);
    await expect.poll(() => reading(page)).toBe(11);
    await expect(backTo(page, 1)).toBeVisible();
    await scrollBy(page, 1);
    await expect.poll(() => reading(page)).toBe(12);
    await expect(back(page)).toHaveCount(0);
  });
});

test.describe('with two pages side by side', () => {
  test.use({ viewport: LANDSCAPE });
  test.beforeEach(({ page }) => openScore(page));

  test('the page beside the one you were on is no jump away', async ({ page }) => {
    await onPage(page, '1,2');
    await goTo(page, 'page 2');
    await onPage(page, '1,2');
    await expect(back(page)).toHaveCount(0);
    await goTo(page, 'page 6');
    await onPage(page, '5,6');
    await expect(backTo(page, 2)).toBeVisible();
    await expect.poll(() => inReach(page)).toBe(true);
    await backTo(page, 2).click();
    await onPage(page, '1,2');
    await expect(back(page)).toHaveCount(0);
  });

  test('it goes once you have turned two pairs on', async ({ page }) => {
    await goTo(page, 'page 6');
    await onPage(page, '5,6');
    await turn(page, 'ArrowRight', '7,8');
    await expect(backTo(page, 1)).toBeVisible();
    await turn(page, 'ArrowRight', '9,10');
    await expect(back(page)).toHaveCount(0);
  });
});
