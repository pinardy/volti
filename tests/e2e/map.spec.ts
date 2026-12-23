import type { Page } from '@playwright/test';
import { labelsShown, pageAt, pieceMap, SNAP, THUMB, xOfPage } from '../../src/pieceMap';
import type { Score } from '../../src/types';
import { chooseSetting, drag, expect, LANDSCAPE, onPage, openScore, PHONE, pressAndHold, ready, scan, showBars, stopAnnotating, take, test, toggleSetting, touch, turn } from './helpers';

/** The page slider as a map of the piece: what is marked along it, what its bubble says, and where a drag lands. */

test.use({ strictConsole: true });

const slider = (page: Page) => page.getByRole('slider', { name: 'Page' });
const letters = (page: Page) => page.locator('.map-letters .map-letter');
const dots = (page: Page) => page.locator('.slider-map .map-dot');
const flagTicks = (page: Page) => page.locator('.slider-map .map-flag');
const notches = (page: Page) => page.locator('.slider-map .map-bookmark');
const cuts = (page: Page) => page.locator('.slider-map .map-cut');
const bubble = (page: Page) => page.locator('.scrub-preview');
/** The page the bubble is at, and what it says is there. */
const bubblePage = (page: Page) => bubble(page).locator('> span:last-child');
const bubbleWords = (page: Page) => bubble(page).locator('.scrub-words');
const back = (page: Page) => page.locator('.way-back');
const flash = (page: Page) => page.locator('.jump-flash');
const letter = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** Mark things on the score straight in what is saved on the device, and open it again: there is no need to tap each one in. */
async function mark(page: Page, patch: Partial<Score>) {
  await page.evaluate(async (patch) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const q = indexedDB.open('leggio');
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error as Error);
    });
    const tx = db.transaction('scores', 'readwrite');
    const store = tx.objectStore('scores');
    const all = await new Promise<Score[]>((resolve) => {
      const q = store.getAll();
      q.onsuccess = () => resolve(q.result as Score[]);
    });
    store.put({ ...all[0], ...patch });
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
  }, patch);
  await page.reload();
  await ready(page);
}

const place = (label: string, page: number, y = 100) => ({ id: `place-${label}-${page}`, label, page, x: 80, y });
const flag = (page: number, done?: number) => ({ id: `flag-${page}-${done ?? 0}`, page, x: 200, y: 300, at: 1, done });

/** Letters A to F and a coda, bar 97 by letter C, three flags to practise and one that is ticked off, two bookmarks, and pages 14 and 15 cut. */
const MARKED: Partial<Score> = {
  places: [place('A', 2), place('B', 5), place('C', 9), place('97', 9, 110), place('D', 12), place('E', 12, 500), place('F', 17), place('Coda', 22)],
  flags: [flag(4), flag(9), flag(18), flag(20, 5)],
  bookmarks: [{ id: 'trio', page: 7, title: 'Trio' }, { id: 'finale', page: 18, title: 'Finale' }],
  cutPages: [14, 15],
};
/** A letter on every page of the 24: A to X. */
const A_TO_X: Partial<Score> = { places: Array.from({ length: 24 }, (_, i) => place(String.fromCharCode(65 + i), i + 1)) };

async function openMarked(page: Page, patch = MARKED) {
  await openScore(page);
  await mark(page, patch);
}

const sliderBox = async (page: Page) => (await page.locator('.page-slider').boundingBox())!;
/** Where a page is on the slider: where the middle of its thumb is when the page is up. `n` may lie between two pages. */
async function xOf(page: Page, n: number, count = 24) {
  const box = await sliderBox(page);
  return box.x + THUMB / 2 + ((n - 1) / (count - 1)) * (box.width - THUMB);
}
/** The middle of the slider, from top to bottom: where its track is. */
const trackY = async (page: Page) => {
  const box = await sliderBox(page);
  return box.y + box.height / 2;
};
/** Where marks are, from left to right: the middle of each. */
const middles = (marks: ReturnType<typeof letters>) => marks.evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map((r) => r.left + r.width / 2));
const boxes = (marks: ReturnType<typeof letters>) => marks.evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width })));

/** Each mark is at its page: `pages` are the pages (or places between pages) they are expected at. */
async function expectAt(page: Page, marks: ReturnType<typeof letters>, pages: number[], count = 24) {
  await expect(marks).toHaveCount(pages.length);
  const found = await middles(marks);
  for (const [i, n] of pages.entries()) expect(Math.abs(found[i] - (await xOf(page, n, count))), `mark ${i + 1} at page ${n}`).toBeLessThan(0.75);
}

/** The names that show do not touch one another and stay on the slider. */
async function expectApart(page: Page) {
  const track = await sliderBox(page);
  const shown = await boxes(letters(page));
  for (const [i, box] of shown.entries()) {
    expect(box.left).toBeGreaterThanOrEqual(track.x - 0.5);
    expect(box.right).toBeLessThanOrEqual(track.x + track.width + 0.5);
    if (i) expect(box.left - shown[i - 1].right, `between names ${i} and ${i + 1}`).toBeGreaterThanOrEqual(1.5);
  }
  return shown;
}

/**
 * What shows by name is what the rule gives for the names as wide as this device's font makes them, the other letters
 * are dots, and all of them are at their places. Tells how many show by name.
 */
async function expectAsRuled(page: Page, marked: Partial<Score>, count = 24) {
  const all = pieceMap({ pageCount: count, ...marked }).letters;
  await expect.poll(async () => (await letters(page).count()) + (await dots(page).count()), { message: 'every letter is there' }).toBe(all.length);
  const box = await sliderBox(page);
  const widths = new Map(await page.locator('.map-ruler .map-letter').evaluateAll((names) => names.map((el) => [el.textContent ?? '', el.getBoundingClientRect().width] as const)));
  const shown = labelsShown(all.map((l) => ({ at: xOfPage(l.at, count, box.width), width: widths.get(l.label) ?? 0 })), box.width);
  await expect(letters(page)).toHaveText(all.filter((_, i) => shown[i]).map((l) => l.label));
  await expectAt(page, dots(page), all.filter((_, i) => !shown[i]).map((l) => l.at), count);
  // A name is in the middle of its place, unless that would put it over the end of the track.
  const found = await boxes(letters(page));
  for (const [i, l] of all.filter((_, i) => shown[i]).entries()) {
    const middle = (found[i].left + found[i].right) / 2;
    const at = await xOf(page, l.at, count);
    if (found[i].left > box.x + 0.5 && found[i].right < box.x + box.width - 0.5) expect(Math.abs(middle - at), `${l.label} at its place`).toBeLessThan(0.75);
    else expect(Math.abs(middle - at)).toBeLessThan(found[i].width / 2);
  }
  await expectApart(page);
  return found.length;
}

/** Press on the slider at a page's place and keep the finger down. */
async function press(page: Page, n: number, off = 0) {
  await page.mouse.move((await xOf(page, n)) + off, await trackY(page));
  await page.mouse.down();
}
const moveTo = async (page: Page, n: number, off = 0) => page.mouse.move((await xOf(page, n)) + off, await trackY(page));

test.describe('on a tablet', () => {
  test('letters, flags, bookmarks and cut pages are marked where their pages are on the slider', async ({ page }) => {
    await openMarked(page);
    // D and E are both on page 12 and share its stretch of the track. There is no room for both names, so E is a dot.
    await expect(letters(page)).toHaveText(['A', 'B', 'C', 'D', 'F', 'Coda']);
    await expectAt(page, letters(page), [2, 5, 9, 11.75, 17, 22]);
    await expectAt(page, dots(page), [12.25]);
    // The flag on page 20 is ticked off.
    await expectAt(page, flagTicks(page), [4, 9, 18]);
    await expectAt(page, notches(page), [7, 18]);

    // Pages 14 and 15 are one grey stretch, from half way after page 13 to half way before page 16.
    await expect(cuts(page)).toHaveCount(1);
    const [cut] = await boxes(cuts(page));
    expect(Math.abs(cut.left - (await xOf(page, 13.5)))).toBeLessThan(0.75);
    expect(Math.abs(cut.right - (await xOf(page, 15.5)))).toBeLessThan(0.75);

    // Letters stand over the track, flags under it, and a cut is the track itself. The bar is as high as it was.
    const y = await trackY(page);
    for (const box of await boxes(letters(page))) expect(box.bottom).toBeLessThanOrEqual(y - 3);
    for (const box of await boxes(flagTicks(page))) expect(box.top).toBeGreaterThanOrEqual(y + 3);
    expect([cut.top, cut.bottom]).toEqual([y - 3, y + 3]);
    expect((await page.locator('.bottombar').boundingBox())!.height).toBe(49);
    await expectApart(page);
  });

  test('a cut at either end of the score reaches the end of the track', async ({ page }) => {
    await openMarked(page, { cutPages: [1, 2, 24] });
    const box = await sliderBox(page);
    const [start, end] = await boxes(cuts(page));
    expect(start.left).toBe(box.x);
    expect(Math.abs(start.right - (await xOf(page, 2.5)))).toBeLessThan(0.75);
    expect(Math.abs(end.left - (await xOf(page, 23.5)))).toBeLessThan(0.75);
    expect(end.right).toBe(box.x + box.width);
  });

  test('the sample score shows its letters A to E, in order, each in the stretch of its own page', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Try a sample score' }).click();
    await ready(page);
    await expect(letters(page)).toHaveText(['A', 'B', 'C', 'D', 'E']);
    await expect(dots(page)).toHaveCount(0);
    // A is alone on page 1. B and C share page 2, and D and E the last page, where E is at the end of the track.
    await expectAt(page, letters(page), [1, 1.75, 2.25, 2.75, 3], 3);
    await expectApart(page);
    await expect(letter(page, 'Go to page 2, letter C')).toBeVisible();
  });

  test('with a letter on every page of a long score the names thin out and never overlap, whatever the width', async ({ page }) => {
    await openMarked(page, A_TO_X);
    const shown: Record<number, number> = {};
    for (const size of [{ width: 820, height: 1180 }, LANDSCAPE, { width: 600, height: 900 }, PHONE, { width: 1400, height: 900 }]) {
      await page.setViewportSize(size);
      await expect.poll(async () => (await page.locator('.page-scrub').boundingBox())!.width, { message: `laid out at ${size.width} wide` }).toBeLessThan(size.width - 250);
      shown[size.width] = await expectAsRuled(page, A_TO_X);
      // The first one always shows, and it is page 1.
      await expect(letters(page).first()).toHaveText('A');
    }
    // Fewer on a phone than on a tablet, and fewer there than on a wide screen.
    expect(shown[PHONE.width]).toBeGreaterThan(2);
    expect(shown[PHONE.width]).toBeLessThan(shown[820]);
    expect(shown[820]).toBeLessThan(24);
    expect(shown[820]).toBeLessThanOrEqual(shown[LANDSCAPE.width]);
    // Wide enough, and all 24 have room.
    await expect(letters(page)).toHaveCount(24);
  });

  test('a score of one page has a track and nothing on it', async ({ page }) => {
    await openScore(page, await scan('one page', 1));
    await mark(page, { places: [place('A', 1)], flags: [flag(1)], bookmarks: [{ id: 'start', page: 1, title: 'Start' }] });
    await expect(page.locator('.page-slider')).toBeDisabled();
    await expect(page.locator('.map-track')).toBeVisible();
    for (const marks of [letters, dots, flagTicks, notches, cuts]) await expect(marks(page)).toHaveCount(0);
  });

  test('longer names are measured, and one that would run off the end of the track is moved in', async ({ page }) => {
    const named = { places: [place('Intro', 1), place('B', 2), place('Scherzo', 12), place('Trio', 13), place('AA', 20), place('Coda', 24)] };
    await openMarked(page, named);
    await expect(letters(page)).toHaveText(['Intro', 'Scherzo', 'AA', 'Coda']);
    await expectAsRuled(page, named);
    const shown = await boxes(letters(page));
    // Each name has the room it takes: no letter of it is cut off, and a wider name takes more.
    expect(await letters(page).evaluateAll((all) => all.every((el) => el.scrollWidth <= el.clientWidth))).toBe(true);
    expect(shown[1].width).toBeGreaterThan(shown[0].width);
    expect(shown[0].width).toBeGreaterThan(shown[2].width);
    const box = await sliderBox(page);
    expect(shown[0].left).toBe(box.x);
    expect(shown[3].right).toBe(box.x + box.width);
    expect(Math.abs((shown[1].left + shown[1].right) / 2 - (await xOf(page, 12)))).toBeLessThan(0.75);

    // A name of many words is cut short, and the bubble and the button have it whole.
    const long = { places: [place('Second movement, slower', 12)] };
    await mark(page, long);
    await expectAsRuled(page, long);
    expect((await boxes(letters(page)))[0].width).toBeLessThanOrEqual(64);
    await expect(letter(page, 'Go to page 12, Second movement, slower')).toBeVisible();
    await press(page, 12);
    await expect(bubbleWords(page)).toHaveText('Second movement, slower');
    await page.mouse.up();
  });

  test('while dragging, the bubble says what is on the page under the finger', async ({ page }) => {
    await openMarked(page);
    await press(page, 9);
    await expect(bubblePage(page)).toHaveText('9');
    await expect(bubbleWords(page)).toHaveText('letter C · bar 97 · 1 flag');
    for (const [n, words] of [[12, 'letters D, E'], [13, 'after letter E'], [14, 'after letter E · cut'], [7, 'Trio'], [18, 'Finale · 1 flag'], [22, 'Coda'], [4, 'after letter A · 1 flag']] as const) {
      await moveTo(page, n);
      await expect(bubblePage(page)).toHaveText(String(n));
      await expect(bubbleWords(page)).toHaveText(words);
    }
    // Nothing is marked on the first page, or before it.
    await moveTo(page, 1);
    await expect(bubblePage(page)).toHaveText('1');
    await expect(bubbleWords(page)).toHaveCount(0);
    // The page turns when the slider is let go.
    await moveTo(page, 9);
    await onPage(page, '1');
    await page.mouse.up();
    await onPage(page, '9');
    await expect(bubble(page)).toHaveCount(0);
    // A screen reader is told the same about the page the slider is at.
    await expect(slider(page)).toHaveAttribute('aria-valuetext', '9, letter C, bar 97, 1 flag');
  });

  test('a page with a letter catches a drag from a few pixels further off, and lets go beyond that', async ({ page }) => {
    await openMarked(page);
    const half = ((await sliderBox(page)).width - THUMB) / 23 / 2;
    // Taken by the thumb on page 1, towards page 5, where letter B is. Page 6 has no letter.
    await press(page, 1);
    await moveTo(page, 6, -half + SNAP - 1.5);
    await expect(bubblePage(page)).toHaveText('5');
    await moveTo(page, 6, -half + SNAP + 1.5);
    await expect(bubblePage(page)).toHaveText('6');
    await moveTo(page, 4, half - SNAP + 1.5);
    await expect(bubblePage(page)).toHaveText('5');
    await moveTo(page, 4, half - SNAP - 1.5);
    await expect(bubblePage(page)).toHaveText('4');
    // Between two pages without a letter, the nearer one it is.
    await moveTo(page, 20, half - 1.5);
    await expect(bubblePage(page)).toHaveText('20');
    await moveTo(page, 20, half + 1.5);
    await expect(bubblePage(page)).toHaveText('21');

    // Every page is still within reach, at its own place and a little to either side of it.
    for (let n = 24; n >= 1; n--) {
      for (const off of [0, -3, 3]) {
        await moveTo(page, n, off);
        await expect(bubblePage(page)).toHaveText(String(n));
        await expect(slider(page)).toHaveValue(String(n));
      }
    }

    // Let go where the letter has caught the drag: its page is the one that comes up.
    await moveTo(page, 6, -half + SNAP - 1.5);
    await page.mouse.up();
    await onPage(page, '5');
    await expect(slider(page)).toHaveValue('5');
    // The keys are the page's again after a drag: Page Down, as a pedal may send it, turns one page and no more.
    await page.keyboard.press('PageDown');
    await onPage(page, '6');
    await page.keyboard.press('g');
    await expect(page.getByRole('complementary', { name: 'Go to a bar or letter' })).toBeVisible();
  });

  test('taken by its edge, the thumb stays where it is until the finger moves', async ({ page }) => {
    await openMarked(page);
    await turn(page, 'ArrowRight', '2');
    await turn(page, 'ArrowRight', '3');
    await showBars(page);
    const step = ((await sliderBox(page)).width - THUMB) / 23;
    // Ten pixels off the middle of the thumb is nearer to the next page than to this one.
    await press(page, 3, 10);
    await expect(bubblePage(page)).toHaveText('3');
    await page.mouse.move((await xOf(page, 3)) + 10 + step, await trackY(page));
    await expect(bubblePage(page)).toHaveText('4');
    await page.mouse.move((await xOf(page, 3)) + 10, await trackY(page));
    await expect(bubblePage(page)).toHaveText('3');
    await page.mouse.up();
    await onPage(page, '3');
    await expect(back(page)).toHaveCount(0);

    // A press anywhere else brings the thumb to the finger.
    await press(page, 15);
    await expect(bubblePage(page)).toHaveText('15');
    await page.mouse.up();
    await onPage(page, '15');
    await expect(back(page)).toHaveText('Back to page 3');
  });

  test('a finger on a touch screen drags the slider the same way', async ({ page, cdp }) => {
    await openMarked(page);
    const y = await trackY(page);
    await touch(cdp, 'touchStart', [[await xOf(page, 1), y]]);
    await expect(bubblePage(page)).toHaveText('1');
    for (const n of [2, 4, 6, 8, 9]) await touch(cdp, 'touchMove', [[await xOf(page, n), y - 30]]);
    await expect(bubblePage(page)).toHaveText('9');
    await expect(bubbleWords(page)).toHaveText('letter C · bar 97 · 1 flag');
    await onPage(page, '1');
    await touch(cdp, 'touchEnd', []);
    await onPage(page, '9');
    await expect(bubble(page)).toHaveCount(0);
    await expect(back(page)).toHaveText('Back to page 1');
  });

  test('tapping a letter goes to it and points it out, as Go to does, and the way back returns', async ({ page }) => {
    await openMarked(page);
    await letter(page, 'Go to page 9, letter C').click();
    await onPage(page, '9');
    await expect(flash(page)).toHaveCount(1);
    // As from the Go to panel, the bars step aside for a place that may lie under them.
    await expect(page.locator('.app.bars-off')).toHaveCount(1);
    // The letter does not keep the keyboard: Space still turns the page.
    expect(await page.evaluate(() => document.activeElement?.className ?? '')).not.toContain('map-letter');
    await expect(back(page)).toHaveText('Back to page 1');
    await back(page).click();
    await onPage(page, '1');
    await expect(back(page)).toHaveCount(0);

    // The same place as from the panel.
    await page.keyboard.press('g');
    await page.getByRole('button', { name: 'Go to letter C, page 9' }).click();
    await onPage(page, '9');
    await expect(flash(page)).toHaveCount(1);
    await expect(back(page)).toHaveText('Back to page 1');

    // A name that is not a letter.
    await showBars(page);
    await letter(page, 'Go to page 22, Coda').click();
    await onPage(page, '22');
    await expect(back(page)).toHaveText('Back to page 1');
  });

  test('with the bars kept up, a tapped letter leaves them up', async ({ page }) => {
    await openMarked(page);
    await toggleSetting(page, 'Hide the bars when you turn');
    await letter(page, 'Go to page 5, letter B').click();
    await onPage(page, '5');
    await expect(flash(page)).toHaveCount(1);
    await expect(page.locator('.app.bars-off')).toHaveCount(0);
    await page.keyboard.press(' ');
    await onPage(page, '6');
  });

  test('where the thumb stands on a letter, pressing there takes the thumb', async ({ page }) => {
    await openMarked(page);
    await toggleSetting(page, 'Hide the bars when you turn');
    await letter(page, 'Go to page 9, letter C').click();
    await onPage(page, '9');
    await expect(flash(page)).toHaveCount(0, { timeout: 4000 });
    // Played on and come back, so that no way back is on offer.
    await turn(page, 'ArrowRight', '10');
    await turn(page, 'ArrowRight', '11');
    await turn(page, 'ArrowLeft', '10');
    await turn(page, 'ArrowLeft', '9');
    await expect(back(page)).toHaveCount(0);

    // The top of the thumb, where the letter's room to tap reaches down over it.
    const [x, y] = [await xOf(page, 9), (await trackY(page)) - 9];
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className, [x, y])).toBe('map-letter');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(bubblePage(page)).toHaveText('9');
    await page.mouse.up();
    await expect(bubble(page)).toHaveCount(0);
    // It was not a tap on the letter: nothing is pointed out.
    await page.waitForTimeout(150);
    await expect(flash(page)).toHaveCount(0);

    // And from there the thumb is dragged as from anywhere else on it.
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(await xOf(page, 17), y, { steps: 4 });
    await expect(bubblePage(page)).toHaveText('17');
    await page.mouse.up();
    await onPage(page, '17');
    await expect(flash(page)).toHaveCount(0);
  });

  test('a mark appears when a flag, a letter, a bookmark or a cut is added, and goes with it', async ({ page, cdp }) => {
    await openScore(page);
    for (const marks of [letters, dots, flagTicks, notches, cuts]) await expect(marks(page)).toHaveCount(0);

    // A flag: there while it is to be practised, gone once it is ticked off, back when that is taken back.
    await turn(page, 'ArrowRight', '2');
    await turn(page, 'ArrowRight', '3');
    await pressAndHold(page, cdp, [300, 500]);
    await expect(page.locator('.stage .flag')).toHaveCount(1);
    await expectAt(page, flagTicks(page), [3]);
    await pressAndHold(page, cdp, [500, 800]);
    await expectAt(page, flagTicks(page), [3]);
    await showBars(page);
    await page.getByRole('button', { name: 'To practise' }).click();
    const list = page.getByRole('complementary', { name: 'To practise' });
    await list.getByRole('checkbox').first().click();
    // One of the two on the page is still to practise.
    await expectAt(page, flagTicks(page), [3]);
    await list.getByRole('checkbox').first().click();
    await expect(flagTicks(page)).toHaveCount(0);
    await list.locator('.flags-fixed summary').click();
    await list.getByRole('checkbox').first().click();
    await expectAt(page, flagTicks(page), [3]);
    await list.getByRole('button', { name: 'Remove flag' }).first().click();
    await expect(flagTicks(page)).toHaveCount(0);
    await page.keyboard.press('Escape');

    // A bookmark.
    await page.getByRole('button', { name: 'Bookmarks and jump links' }).click();
    await page.getByRole('button', { name: 'Bookmark page 3' }).click();
    await expectAt(page, notches(page), [3]);
    await page.getByRole('button', { name: 'Remove bookmark Page 3' }).click();
    await expect(notches(page)).toHaveCount(0);
    await page.keyboard.press('Escape');

    // A letter, as soon as it is named, and a bar number, which the slider does not show.
    await take(page, 'm');
    await page.mouse.click(300, 300);
    await page.keyboard.type('a');
    await page.keyboard.press('Enter');
    await expect(letters(page)).toHaveText(['A']);
    await expectAt(page, letters(page), [3]);
    await page.mouse.click(120, 110);
    await page.keyboard.type('40');
    await page.keyboard.press('Enter');
    await expect(page.locator('.stage .place')).toHaveCount(2);
    await expect(letters(page)).toHaveText(['A']);
    // Renamed, and then with its name taken away.
    await page.mouse.click(300, 300);
    await page.keyboard.type('Trio');
    await page.keyboard.press('Enter');
    await expect(letters(page)).toHaveText(['Trio']);
    await page.mouse.click(300, 300);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Enter');
    await expect(page.locator('.stage .place')).toHaveCount(1);
    await expect(letters(page)).toHaveCount(0);

    // A page cut whole, and played again.
    await take(page, 'c');
    await page.getByRole('button', { name: 'Cut all of page 3' }).click();
    await expect(cuts(page)).toHaveCount(1);
    await expect(cuts(page)).toHaveAttribute('data-from', '3');
    await page.getByRole('button', { name: 'Play page 3 again' }).click();
    await expect(cuts(page)).toHaveCount(0);
    await stopAnnotating(page);
  });

  test('another window follows', async ({ page, cdp, pageErrors }) => {
    await openMarked(page);
    const other = await page.context().newPage();
    other.on('pageerror', (e) => pageErrors.push(e.message));
    await other.goto('./');
    await ready(other);
    await expect(letters(other)).toHaveText(['A', 'B', 'C', 'D', 'F', 'Coda']);
    await expect(flagTicks(other)).toHaveCount(3);

    // A flag added here shows there.
    await pressAndHold(page, cdp, [300, 500]);
    await expectAt(page, flagTicks(page), [1, 4, 9, 18]);
    await expectAt(other, flagTicks(other), [1, 4, 9, 18]);

    // A bookmark and a cut made there show here, and a letter taken away there goes here.
    await other.bringToFront();
    await other.getByRole('button', { name: 'Bookmarks and jump links' }).click();
    await other.getByRole('button', { name: 'Bookmark page 1' }).click();
    await other.getByRole('button', { name: 'Remove bookmark Trio' }).click();
    await other.keyboard.press('Escape');
    await expectAt(page, notches(page), [1, 18]);
    await take(other, 'c');
    await other.getByRole('button', { name: 'Cut all of page 1' }).click();
    await expect(cuts(page)).toHaveCount(2);
    await expect(cuts(page).first()).toHaveAttribute('data-to', '1');
    await take(other, 'm');
    await turn(other, 'ArrowRight', '2');
    await expect(other.locator('.stage .place')).toHaveCount(1);
    await other.locator('.stage .place').click();
    await other.keyboard.press('Control+a');
    await other.keyboard.press('Delete');
    await other.keyboard.press('Enter');
    await expect(letters(other)).toHaveText(['B', 'C', 'D', 'F', 'Coda']);
    await expect(letters(page)).toHaveText(['B', 'C', 'D', 'F', 'Coda']);
  });

  test('turning pages and drawing on them leave the map as it is', async ({ page }) => {
    await openMarked(page);
    await page.evaluate(() => {
      (window as unknown as { mapChanges: number }).mapChanges = 0;
      const watch = new MutationObserver((changes) => ((window as unknown as { mapChanges: number }).mapChanges += changes.length));
      for (const layer of document.querySelectorAll('.slider-map, .map-letters')) watch.observe(layer, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    const changes = () => page.evaluate(() => (window as unknown as { mapChanges: number }).mapChanges);
    for (const n of [2, 3, 4]) await turn(page, 'ArrowRight', String(n));
    await turn(page, 'End', '24');
    await take(page, 'p');
    await drag(page, [200, 300], [500, 340]);
    await drag(page, [200, 500], [500, 540]);
    await expect(page.locator('.stage .ink-main > path')).toHaveCount(2);
    await stopAnnotating(page);
    await showBars(page);
    await press(page, 9);
    await moveTo(page, 12);
    await expect(bubblePage(page)).toHaveText('12');
    await page.mouse.up();
    await onPage(page, '12');
    expect(await changes()).toBe(0);
    // It does follow what it shows.
    await take(page, 'c');
    await page.getByRole('button', { name: 'Cut all of page 12' }).click();
    await expect(cuts(page)).toHaveCount(2);
    expect(await changes()).toBeGreaterThan(0);
  });

  test('the slider is still a slider: its keys turn pages, and the letters are named for a screen reader', async ({ page }) => {
    await openMarked(page);
    await expect(slider(page)).toHaveValue('1');
    await expect(slider(page)).not.toHaveAttribute('aria-valuetext');
    await slider(page).focus();
    await page.keyboard.press('ArrowRight');
    await onPage(page, '2');
    await expect(slider(page)).toHaveAttribute('aria-valuetext', '2, letter A');
    await page.keyboard.press('ArrowLeft');
    await onPage(page, '1');
    await expect(back(page)).toHaveCount(0);
    // What is only drawn is not read out. The letters are buttons, each with a name that says where it leads.
    await expect(page.locator('.slider-map')).toHaveAttribute('aria-hidden', 'true');
    expect(await letters(page).evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')))).toEqual(['Go to page 2, letter A', 'Go to page 5, letter B', 'Go to page 9, letter C', 'Go to page 12, letter D', 'Go to page 17, letter F', 'Go to page 22, Coda']);
    // The Tab key goes from the slider straight on to the page number.
    await page.keyboard.press('Tab');
    await expect(page.locator('.page-count')).toBeFocused();
  });

  test('the marks hide with the bars, and under the performance lock', async ({ page }) => {
    await openMarked(page);
    await expect(letter(page, 'Go to page 9, letter C')).toBeVisible();
    await turn(page, 'ArrowRight', '2');
    await expect(page.locator('.app.bars-off')).toHaveCount(1);
    await expect(letter(page, 'Go to page 9, letter C')).toBeHidden();
    // Where the letter was, a tap is a tap on the page.
    const at = [await xOf(page, 9), (await trackY(page)) - 14];
    expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.stage'), at)).toBe(true);
    await showBars(page);
    await expect(letter(page, 'Go to page 9, letter C')).toBeVisible();

    await page.getByRole('button', { name: /^Performance lock/ }).hover();
    await page.mouse.down();
    await expect(page.locator('.app.is-locked')).toHaveCount(1);
    await page.mouse.up();
    await expect(page.locator('.bottombar')).toBeHidden();
    await expect(letter(page, 'Go to page 9, letter C')).toBeHidden();
  });

  test('the marks can be told from the bar in both of its colours', async ({ page }) => {
    await openMarked(page);
    /** How strongly each kind of mark stands out from what is behind it, as a contrast ratio. */
    const contrasts = () =>
      page.evaluate(() => {
        const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        const rgb = (colour: string) => {
          canvas.clearRect(0, 0, 1, 1);
          canvas.fillStyle = colour;
          canvas.fillRect(0, 0, 1, 1);
          return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const light = (colour: number[]) => colour.map((c) => c / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
        const ratio = (a: string, b: string) => {
          const [hi, lo] = [light(rgb(a)), light(rgb(b))].sort((x, y) => y - x);
          return (hi + 0.05) / (lo + 0.05);
        };
        const style = (selector: string) => getComputedStyle(document.querySelector(selector)!);
        const bar = style('.bottombar').backgroundColor;
        const track = getComputedStyle(document.documentElement).getPropertyValue('--bar-3');
        return {
          letter: ratio(style('.map-letters .map-letter').color, bar),
          flag: ratio(style('.map-flag').backgroundColor, bar),
          bookmark: ratio(style('.map-bookmark').backgroundColor, track),
          track: ratio(track, bar),
          cut: style('.map-cut').backgroundColor === bar,
        };
      });
    for (const theme of ['Dark', 'Light']) {
      await chooseSetting(page, 'Colour of the bars', theme);
      const found = await contrasts();
      expect(found.letter, `letters on ${theme} bars`).toBeGreaterThan(4.5);
      expect(found.flag, `flags on ${theme} bars`).toBeGreaterThan(3);
      expect(found.bookmark, `bookmarks on ${theme} bars`).toBeGreaterThan(3);
      expect(found.track).toBeGreaterThan(1.15);
      // A cut fades the track towards the bar, whichever colour that is.
      expect(found.cut).toBe(true);
      await expect(letters(page)).toHaveText(['A', 'B', 'C', 'D', 'F', 'Coda']);
      await expectApart(page);
    }
    // The page's own colour changes nothing on the bar.
    const dark = await contrasts();
    await chooseSetting(page, 'Colour of the bars', 'Dark');
    const before = await contrasts();
    await chooseSetting(page, 'Page colour', 'Night');
    expect(await contrasts()).toEqual(before);
    await chooseSetting(page, 'Page colour', 'Sepia');
    expect(await contrasts()).toEqual(before);
    expect(dark).not.toEqual(before);
  });
});

test.describe('two pages side by side', () => {
  test.use({ viewport: LANDSCAPE });

  test('the map is the same, and a letter brings up the pair its page is in', async ({ page }) => {
    await openMarked(page);
    await onPage(page, '1,2');
    await expectAsRuled(page, MARKED);
    await expectAt(page, flagTicks(page), [4, 9, 18]);
    await expectAt(page, notches(page), [7, 18]);
    await letter(page, 'Go to page 12, letter D').click();
    await onPage(page, '11,12');
    await expect(flash(page)).toHaveCount(1);
    await expect(back(page)).toHaveText('Back to page 1');
    await back(page).click();
    await onPage(page, '1,2');

    await showBars(page);
    await press(page, 17);
    await expect(bubbleWords(page)).toHaveText('letter F');
    await page.mouse.up();
    await onPage(page, '17,18');
  });
});

test.describe('the scrolling layout', () => {
  test('the map is the same, and a letter scrolls to its page', async ({ page }) => {
    await openMarked(page);
    await chooseSetting(page, 'Layout', 'Scroll');
    await expect(page.locator('.scroller .sheet[data-state="ready"]').first()).toBeVisible();
    await expect(letters(page)).toHaveText(['A', 'B', 'C', 'D', 'F', 'Coda']);
    await expectAt(page, letters(page), [2, 5, 9, 11.75, 17, 22]);
    await letter(page, 'Go to page 9, letter C').click();
    await expect(page.locator('.scroller .sheet[data-page="9"][data-state="ready"]')).toBeVisible();
    await expect(back(page)).toHaveText('Back to page 1');
    await showBars(page);
    await expect(slider(page)).toHaveValue('9');
    await expect(page.locator('.page-count')).toContainText('9 of 24');

    await press(page, 5);
    await expect(bubbleWords(page)).toHaveText('letter B');
    await page.mouse.up();
    await expect(slider(page)).toHaveValue('5');
    await expect(page.locator('.scroller .sheet[data-page="5"][data-state="ready"]')).toBeVisible();
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });

  test('the letters that fit show by name, the others are dots, and everything is at its page', async ({ page }) => {
    await openMarked(page);
    const box = await sliderBox(page);
    expect(box.width).toBeGreaterThan(60);
    // Seven names have no room on so short a slider. The earlier of two that would touch is the one that shows.
    const byName = await expectAsRuled(page, MARKED);
    expect(byName).toBeGreaterThanOrEqual(2);
    expect(byName).toBeLessThan(6);
    await expect(letters(page).first()).toHaveText('A');
    await expect(letters(page).filter({ hasText: 'F' })).toHaveCount(1);
    await expectAt(page, flagTicks(page), [4, 9, 18]);
    await expectAt(page, notches(page), [7, 18]);
    const [cut] = await boxes(cuts(page));
    expect(Math.abs(cut.left - (await xOf(page, 13.5)))).toBeLessThan(0.75);
    expect(Math.abs(cut.right - (await xOf(page, 15.5)))).toBeLessThan(0.75);
    const shown = await expectApart(page);
    // A name that shows is wide enough for a finger.
    for (const name of shown) expect(name.width).toBeGreaterThanOrEqual(24);
    expect((await page.locator('.bottombar').boundingBox())!.height).toBe(49);

    await letter(page, 'Go to page 17, letter F').click();
    await onPage(page, '17');
    await expect(flash(page)).toHaveCount(1);
    await expect(back(page)).toHaveText('Back to page 1');
  });

  test('the sample score and a score with a letter on every page keep their names apart', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Try a sample score' }).click();
    await ready(page);
    await expect.poll(async () => (await letters(page).count()) + (await dots(page).count())).toBe(5);
    expect((await expectApart(page)).length).toBeGreaterThanOrEqual(3);
    await expect(letters(page).first()).toHaveText('A');

    // Twelve letters on its three pages.
    const twelve = { places: Array.from({ length: 12 }, (_, i) => place(String.fromCharCode(65 + i), 1 + Math.floor(i / 4), 100 + i * 50)) };
    await mark(page, twelve);
    expect(await expectAsRuled(page, twelve, 3)).toBeGreaterThanOrEqual(3);
  });

  test('every page is within reach of a finger that moves by whole pixels, and the bubble stays on the screen', async ({ page }) => {
    await openMarked(page);
    const box = await sliderBox(page);
    const y = await trackY(page);
    const lettered = new Set([2, 5, 9, 12, 17, 22]);
    // Taken by the middle of its thumb, which is on page 1, and drawn from one end of the slider to the other.
    const start = box.x + THUMB / 2;
    await page.mouse.move(start, y);
    await page.mouse.down();
    const reached = new Set<number>();
    for (let x = Math.ceil(box.x); x <= box.x + box.width; x++) {
      await page.mouse.move(x, y);
      // What the rule says for this place is what the slider and its bubble show.
      const at = pageAt(x - box.x, box.width, 24, lettered);
      await expect(slider(page)).toHaveValue(String(at));
      await expect(bubblePage(page)).toHaveText(String(at));
      reached.add(at);
      if (x % 12 === 0) {
        const bubbleBox = (await bubble(page).boundingBox())!;
        expect(bubbleBox.x).toBeGreaterThanOrEqual(0);
        expect(bubbleBox.x + bubbleBox.width).toBeLessThanOrEqual(PHONE.width);
      }
    }
    expect([...reached]).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));

    await page.mouse.move(await xOf(page, 9), y);
    await expect(bubbleWords(page)).toHaveText('letter C · bar 97 · 1 flag');
    // The words fit in the bubble.
    expect(await bubbleWords(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().width <= el.parentElement!.clientWidth)).toBe(true);
    await page.mouse.up();
    await onPage(page, '9');
  });
});
