import type { Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { tempoShape } from '../../src/tempo';
import type { Item, Score, TempoItem } from '../../src/types';
import { chooseSetting, drag, expect, exportPdf, inHand, onPage, openScore, pagesShown, penStroke, PHONE, ready, stopAnnotating, stored, storedItems, storedScore, strokes, take, test, turn, type Point } from './helpers';

// Nothing here should so much as write an error to the console.
test.use({ strictConsole: true });

const BLACK = '#1f2023';
const RED = '#c8362b';

const card = (page: Page) => page.locator('.tempo-card');
const shownTempo = (page: Page) => card(page).locator('.tempo-value');
/** The tempo marks on the page, as buttons. */
const marks = (page: Page) => page.locator('.stage .ink-main .tempo-mark');
const strip = (page: Page) => page.locator('.beat-strip');
const tools = (page: Page) => page.locator('.tools-card');

/** A tempo mark as it is saved. Both of these are in the empty top of the page, left and right of the title. */
const tempo = (id: string, bpm: number, more: Partial<TempoItem> = {}): Item => ({ id, type: 'tempo', x: 110, y: 42, bpm, color: BLACK, ...more });
const LEFT = { x: 110, y: 42 };
const RIGHT = { x: 480, y: 42 };

/** Put markings on a page, and change the score, behind the app's back. Then open the app again. */
async function seed(page: Page, items: Item[], change: Partial<Score> = {}, n = 1) {
  await openScore(page);
  const [score] = (await stored(page)).scores;
  await page.evaluate(
    async ([score, record]) => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const q = indexedDB.open('leggio');
        q.onsuccess = () => resolve(q.result);
      });
      await new Promise<void>((resolve) => {
        const tx = db.transaction(['scores', 'annotations'], 'readwrite');
        tx.objectStore('scores').put(score);
        tx.objectStore('annotations').put(record);
        tx.oncomplete = () => resolve();
      });
      db.close();
    },
    [{ ...score, ...change }, { scoreId: score.id, page: n, items }] as const,
  );
  await page.reload();
  await ready(page);
}

/** Where a point of the page is on screen. */
async function at(page: Page, { x, y }: { x: number; y: number }): Promise<Point> {
  const r = (await page.locator('.stage .ink-main').first().boundingBox())!;
  return [r.x + (x * r.width) / 595, r.y + (y * r.width) / 595];
}

/** Take the tempo tool from the More menu, which also starts annotating. */
async function tempoTool(page: Page) {
  if (!(await page.locator('.palette').count())) await take(page, 'p');
  await page.getByRole('button', { name: 'More tools and palette options' }).click();
  await page.locator('.palette-menu').getByRole('button', { name: 'Tempo mark' }).click();
  await expect(inHand(page, 'Tempo mark')).toBeVisible();
  await expect(page.locator('.palette-menu')).toHaveCount(0);
}

type Click = { run: number; at: number; hz: number };
type Heard = { clicks: Click[] };

/** Keep what the metronome schedules: when each click sounds on the audio clock, at what pitch, and in which start of the metronome. */
async function listen(page: Page) {
  await page.addInitScript(() => {
    const clicks: Click[] = [];
    const runs: BaseAudioContext[] = [];
    (window as unknown as Heard).clicks = clicks;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (this: OscillatorNode, when = 0) {
      if (!runs.includes(this.context)) runs.push(this.context);
      clicks.push({ run: runs.indexOf(this.context), at: when, hz: this.frequency.value });
      start.call(this, when);
    };
  });
}
/** The beats of the latest start: 1568 Hz for the first of a bar, 1046 Hz for the others, 660 Hz for the count-in. */
const beats = (page: Page) =>
  page.evaluate(() => {
    const all = (window as unknown as Heard).clicks;
    const run = Math.max(-1, ...all.map((c) => c.run));
    return all.filter((c) => c.run === run && [1568, 1046, 660].includes(c.hz));
  });
/** How many times the metronome has started. */
const starts = (page: Page) => page.evaluate(() => new Set((window as unknown as Heard).clicks.map((c) => c.run)).size);
/** The tempo of the last two beats, which the clicks are set apart by on the audio clock. */
async function playing(page: Page) {
  const heard = await beats(page);
  if (heard.length < 2) return null;
  return Math.round(60 / (heard[heard.length - 1].at - heard[heard.length - 2].at));
}
/** Wait until the metronome plays at this tempo. */
const plays = (page: Page, bpm: number) => expect.poll(() => playing(page), { message: `metronome at ${bpm}` }).toBe(bpm);

/** The words on the first page of a PDF, and where each starts. */
async function words(bytes: Uint8Array) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const fonts = createRequire(import.meta.url).resolve('pdfjs-dist/package.json').replace('package.json', 'standard_fonts/');
  const task = getDocument({ data: new Uint8Array(bytes), standardFontDataUrl: fonts, verbosity: 0 });
  const content = await (await (await task.promise).getPage(1)).getTextContent();
  await task.destroy();
  return content.items.flatMap((i) => ('str' in i ? [{ text: i.str, x: i.transform[4] as number, y: i.transform[5] as number, size: i.height }] : []));
}

test('the tempo tool puts a mark where the page is tapped, with the score’s tempo, and its card sets it', async ({ page }) => {
  await openScore(page);
  await tempoTool(page);
  await expect(page.locator('.annotate-hint')).toContainText('Tap the page where a tempo starts, and set it.');
  await page.mouse.click(...(await at(page, LEFT)));
  await expect(card(page)).toBeVisible();
  // A score that has no tempo yet starts with the metronome's 80. The mark is on the page at once, as the card has it.
  await expect(shownTempo(page)).toContainText('80');
  await expect(marks(page)).toHaveCount(1);
  await expect(marks(page)).toHaveText('= 80');

  await card(page).getByRole('button', { name: 'Faster' }).click();
  await card(page).getByRole('button', { name: 'Faster' }).click();
  await card(page).getByRole('button', { name: 'Slower' }).click();
  await expect(shownTempo(page)).toContainText('81');
  await expect(marks(page)).toHaveText('= 81');
  await card(page).getByRole('slider', { name: 'Tempo' }).fill('132');
  await expect(marks(page)).toHaveText('= 132');
  // Keys do it too.
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('+');
  await page.keyboard.press('-');
  await expect(shownTempo(page)).toContainText('133');

  // Four taps half a second apart are 120 to the minute. The clock is held still so that the test does not depend on its own speed.
  await page.evaluate(() => {
    const real = performance.now.bind(performance);
    let now = real();
    performance.now = () => now;
    const tap = [...document.querySelectorAll<HTMLButtonElement>('.tempo-card button')].find((b) => b.textContent === 'Tap tempo')!;
    for (let i = 0; i < 4; i++) {
      tap.click();
      now += 500;
    }
    performance.now = real;
  });
  await expect(shownTempo(page)).toContainText('120');
  await card(page).getByLabel('Beats in a bar').selectOption('3');
  await card(page).getByRole('button', { name: 'Done' }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(marks(page)).toHaveText('= 120');

  await expect.poll(() => storedItems(page, 1)).toMatchObject([{ type: 'tempo', bpm: 120, beats: 3, color: BLACK, layer: 'mine' }]);
  const [saved] = (await storedItems(page, 1)) as TempoItem[];
  expect(Math.hypot(saved.x - LEFT.x, saved.y - LEFT.y)).toBeLessThan(1);
  // Nothing a version that does not know tempo marks would take for a size: see TempoItem.
  expect(Object.keys(saved).sort()).toEqual(['beats', 'bpm', 'color', 'id', 'layer', 'type', 'x', 'y']);
  // Setting a mark is not setting the metronome: the score has no tempo of its own yet.
  expect((await storedScore(page)).tempo).toBeUndefined();

  // Placing it and setting it were one step.
  await page.keyboard.press('Control+z');
  await expect(marks(page)).toHaveCount(0);
  await expect.poll(() => storedItems(page, 1)).toEqual([]);
  await page.keyboard.press('Control+Shift+z');
  await expect(marks(page)).toHaveText('= 120');
});

test('a new mark starts with the tempo the metronome has for this score', async ({ page }) => {
  await seed(page, [], { tempo: 104, beats: 3 });
  await tempoTool(page);
  await page.mouse.click(...(await at(page, RIGHT)));
  await expect(shownTempo(page)).toContainText('104');
  // Its bar is the metronome's until it is given one of its own.
  await expect(card(page).getByLabel('Beats in a bar')).toHaveValue('0');
  await card(page).getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => storedItems(page, 1)).toMatchObject([{ type: 'tempo', bpm: 104 }]);
  expect((await storedItems(page, 1))[0]).not.toHaveProperty('beats');
});

test('a tap elsewhere, Escape and Back keep the tempo; Cancel puts nothing on the page', async ({ page }) => {
  await openScore(page);
  await tempoTool(page);
  await page.mouse.click(...(await at(page, LEFT)));
  await card(page).getByRole('button', { name: 'Faster' }).click();
  // The tap that closes the card does nothing else: no second mark where it lands.
  await page.mouse.click(400, 600);
  await expect(card(page)).toHaveCount(0);
  await expect(marks(page)).toHaveCount(1);
  await expect.poll(() => storedItems(page, 1)).toMatchObject([{ bpm: 81 }]);

  await page.mouse.click(400, 600);
  await expect(card(page)).toBeVisible();
  await expect(marks(page)).toHaveCount(2);
  await card(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(marks(page)).toHaveCount(1);

  await page.mouse.click(400, 600);
  await card(page).getByRole('slider', { name: 'Tempo' }).fill('60');
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect.poll(() => storedItems(page, 1)).toMatchObject([{ bpm: 81 }, { bpm: 60 }]);
  // Escape closed the card only: the tools are still out.
  await expect(page.locator('.palette')).toBeVisible();

  await page.mouse.click(...(await at(page, RIGHT)));
  await card(page).getByRole('slider', { name: 'Tempo' }).fill('200');
  // The Back button of an Android tablet.
  await page.evaluate(() => history.back());
  await expect(card(page)).toHaveCount(0);
  await expect.poll(() => storedItems(page, 1)).toMatchObject([{ bpm: 81 }, { bpm: 60 }, { bpm: 200 }]);
  await expect(page.locator('.palette')).toBeVisible();
});

test('tapped while reading, a mark starts the metronome at its tempo and the page stays; a second tap stops it', async ({ page, cdp }) => {
  await listen(page);
  await seed(page, [tempo('fast', 132, RIGHT)]);
  const spot = await at(page, RIGHT);
  // Without a mark under it, a tap there turns the page.
  await turn(page, 'ArrowRight', '2');
  await page.mouse.click(...spot);
  await onPage(page, '3');
  await turn(page, 'Home', '1');

  await expect(marks(page)).toHaveAttribute('aria-pressed', 'false');
  await page.mouse.click(...spot);
  await expect(marks(page)).toHaveAttribute('aria-pressed', 'true');
  // The card of the practice tools stays away from the music: the beat alone shows that the metronome runs.
  await expect(strip(page)).toBeVisible();
  await expect(tools(page)).toBeHidden();
  await plays(page, 132);
  expect(await pagesShown(page)).toBe('1');
  // The first beat of the bar comes first: nobody asked for a count-in.
  expect((await beats(page))[0].hz).toBe(1568);
  // It is that place's tempo, not the score's.
  await page.waitForTimeout(600);
  expect((await storedScore(page)).tempo).toBeUndefined();

  await page.mouse.click(...spot);
  await expect(marks(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(strip(page)).toHaveCount(0);
  expect(await pagesShown(page)).toBe('1');

  // A finger does the same, and so does a stylus, which does not start to draw there.
  await page.touchscreen.tap(...spot);
  await expect(marks(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(strip(page)).toBeVisible();
  await page.touchscreen.tap(...spot);
  await expect(strip(page)).toHaveCount(0);
  await penStroke(cdp, [spot]);
  await expect(marks(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.palette')).toHaveCount(0);
  await penStroke(cdp, [spot]);
  await expect(strip(page)).toHaveCount(0);
  expect(await pagesShown(page)).toBe('1');
  expect(await storedItems(page, 1)).toHaveLength(1);
});

test('with two marks, a tap on the other one moves the metronome to its tempo and its bar, from the top', async ({ page }) => {
  await listen(page);
  await seed(page, [tempo('slow', 60, { ...LEFT, beats: 3 }), tempo('fast', 132, RIGHT)]);
  const slow = page.getByRole('button', { name: 'Tempo mark, 60 beats a minute' });
  const fast = page.getByRole('button', { name: 'Tempo mark, 132 beats a minute' });
  await page.mouse.click(...(await at(page, LEFT)));
  await expect(slow).toHaveAttribute('aria-pressed', 'true');
  await expect(fast).toHaveAttribute('aria-pressed', 'false');
  await plays(page, 60);
  // The slow one has a bar of three.
  await expect(strip(page).locator('.beat')).toHaveCount(3);
  expect(await starts(page)).toBe(1);

  await page.mouse.click(...(await at(page, RIGHT)));
  await expect(slow).toHaveAttribute('aria-pressed', 'false');
  await expect(fast).toHaveAttribute('aria-pressed', 'true');
  await plays(page, 132);
  // Started afresh, on the first beat of a bar, which is the metronome's four again.
  expect(await starts(page)).toBe(2);
  expect((await beats(page))[0].hz).toBe(1568);
  await expect(strip(page).locator('.beat')).toHaveCount(4);

  await page.mouse.click(...(await at(page, RIGHT)));
  await expect(fast).toHaveAttribute('aria-pressed', 'false');
  await expect(strip(page)).toHaveCount(0);
});

test('a mark counts in when the metronome is set to, and its own card shows and stops what a mark started', async ({ page }) => {
  await listen(page);
  await seed(page, [tempo('fast', 132, RIGHT)], { tempo: 72 });
  const spot = await at(page, RIGHT);
  await page.getByRole('button', { name: 'Metronome and tuner' }).click();
  await tools(page).getByRole('button', { name: 'Count-in' }).click();
  await expect(tools(page).locator('.tempo-value')).toContainText('72');
  await tools(page).getByRole('button', { name: 'Close metronome and tuner' }).click();
  await expect(tools(page)).toHaveCount(0);

  await page.mouse.click(...spot);
  await plays(page, 132);
  await expect.poll(async () => (await beats(page)).length).toBeGreaterThan(5);
  // One bar of four in the count-in's voice, and then the first beat of the pattern.
  expect((await beats(page)).slice(0, 5).map((b) => b.hz)).toEqual([660, 660, 660, 660, 1568]);

  // The card, when it is asked for, shows what is sounding.
  await strip(page).click();
  await expect(tools(page).locator('.tempo-value')).toContainText('132');
  await tools(page).getByRole('button', { name: 'Stop' }).click();
  await expect(marks(page)).toHaveAttribute('aria-pressed', 'false');
  // Stopped, it is the score's own tempo again, which the mark has not touched.
  await expect(tools(page).locator('.tempo-value')).toContainText('72');
  expect((await storedScore(page)).tempo).toBe(72);

  // Started by hand it plays the score's tempo, and a tap on the mark takes it to the mark's.
  await tools(page).getByRole('button', { name: 'Start' }).click();
  await plays(page, 72);
  await page.mouse.click(...spot);
  await expect(marks(page)).toHaveAttribute('aria-pressed', 'true');
  await plays(page, 132);
  // A tempo changed by hand in the card is the metronome's own from there on: the mark is let go of and stays as it is.
  await tools(page).getByRole('button', { name: 'Faster' }).click();
  await expect(tools(page).locator('.tempo-value')).toContainText('133');
  await expect(marks(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(tools(page).getByRole('button', { name: 'Stop' })).toBeVisible();
  await plays(page, 133);
  await expect.poll(async () => (await storedScore(page)).tempo).toBe(133);
  await expect(marks(page)).toHaveText('= 132');
  await tools(page).getByRole('button', { name: 'Stop' }).click();
  expect(await pagesShown(page)).toBe('1');
});

test('a mark is still there after a reload, and is moved, set again, deleted and brought back', async ({ page }) => {
  await openScore(page);
  await tempoTool(page);
  await page.mouse.click(...(await at(page, LEFT)));
  await card(page).getByRole('slider', { name: 'Tempo' }).fill('96');
  await card(page).getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => storedItems(page, 1)).toMatchObject([{ type: 'tempo', bpm: 96 }]);
  await page.reload();
  await ready(page);
  await expect(marks(page)).toHaveText('= 96');

  // Dragged with its own tool, it moves without opening.
  await tempoTool(page);
  await drag(page, await at(page, LEFT), await at(page, RIGHT));
  await expect(card(page)).toHaveCount(0);
  await expect
    .poll(async () => {
      const [moved] = (await storedItems(page, 1)) as TempoItem[];
      return Math.hypot(moved.x - RIGHT.x, moved.y - RIGHT.y);
    })
    .toBeLessThan(2);

  // Tapped, it opens with what it has.
  await page.mouse.click(...(await at(page, RIGHT)));
  await expect(shownTempo(page)).toContainText('96');
  await expect(marks(page)).toHaveCount(1);
  await card(page).getByLabel('Beats in a bar').selectOption('6');
  await card(page).getByRole('button', { name: 'Slower' }).click();
  await card(page).getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => storedItems(page, 1)).toMatchObject([{ bpm: 95, beats: 6 }]);
  // Opened and closed with nothing changed, it is not saved again.
  await page.mouse.click(...(await at(page, RIGHT)));
  await expect(card(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(marks(page)).toHaveText('= 96');
  await page.keyboard.press('Control+Shift+z');
  await expect(marks(page)).toHaveText('= 95');

  await page.mouse.click(...(await at(page, RIGHT)));
  await card(page).getByRole('button', { name: 'Delete' }).click();
  await expect(marks(page)).toHaveCount(0);
  await expect.poll(() => storedItems(page, 1)).toEqual([]);
  await page.keyboard.press('Control+z');
  await expect(marks(page)).toHaveText('= 95');

  // The eraser takes it like any marking.
  await take(page, 'e');
  const [x, y] = await at(page, RIGHT);
  await drag(page, [x - 60, y], [x + 60, y]);
  await expect(marks(page)).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(marks(page)).toHaveCount(1);
  await expect.poll(() => storedItems(page, 1)).toMatchObject([{ type: 'tempo', bpm: 95, beats: 6 }]);
});

test('with Select a tap sets the mark, and it is recoloured, resized and deleted like other markings', async ({ page }) => {
  await seed(page, [tempo('a', 96)]);
  await take(page, 'v');
  await page.mouse.click(...(await at(page, LEFT)));
  await expect(card(page)).toBeVisible();
  await expect(page.locator('.sel-box')).toBeVisible();
  await card(page).getByRole('button', { name: 'Faster' }).click();
  await card(page).getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.sel-box')).toBeVisible();
  await page.locator('.palette').getByRole('radio', { name: 'Red' }).click();
  await expect.poll(() => storedItems(page, 1)).toMatchObject([{ bpm: 97, color: RED }]);
  await expect(marks(page).locator('text')).toHaveAttribute('fill', RED);

  // Pulled by the round handle it grows.
  const before = (await marks(page).boundingBox())!;
  const handle = (await page.locator('.sel-handle').boundingBox())!;
  await drag(page, [handle.x + handle.width / 2, handle.y + handle.height / 2], [handle.x + 60, handle.y + 40]);
  await expect.poll(async () => ((await storedItems(page, 1))[0] as TempoItem).scale ?? 1).toBeGreaterThan(1.3);
  expect((await marks(page).boundingBox())!.width).toBeGreaterThan(before.width * 1.3);

  await page.keyboard.press('Delete');
  await expect(marks(page)).toHaveCount(0);
  await expect.poll(() => storedItems(page, 1)).toEqual([]);
});

test('a tap with the pen in hand sets the mark and leaves no dot on it', async ({ page, cdp }) => {
  await seed(page, [tempo('a', 96)]);
  await take(page, 'p');
  const [x, y] = await at(page, LEFT);
  await penStroke(cdp, [[x, y], [x + 0.5, y + 0.4]]);
  await expect(card(page)).toBeVisible();
  await expect(shownTempo(page)).toContainText('96');
  await expect(strokes(page)).toHaveCount(0);
  await card(page).getByRole('button', { name: 'Done' }).click();
  expect(await storedItems(page, 1)).toHaveLength(1);
});

test('a mark that is playing follows what is done to it: set again it changes the tempo, erased it stops', async ({ page }) => {
  await listen(page);
  await seed(page, [tempo('a', 132, RIGHT)]);
  const spot = await at(page, RIGHT);
  await page.mouse.click(...spot);
  await plays(page, 132);
  await tempoTool(page);
  // Marking the page does not stop the metronome.
  await expect(marks(page)).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.click(...spot);
  await card(page).getByRole('slider', { name: 'Tempo' }).fill('90');
  await card(page).getByRole('button', { name: 'Done' }).click();
  await plays(page, 90);
  expect(await starts(page)).toBe(1);
  await take(page, 'e');
  await drag(page, [spot[0] - 60, spot[1]], [spot[0] + 60, spot[1]]);
  await expect(marks(page)).toHaveCount(0);
  await expect(strip(page)).toHaveCount(0);
  // Brought back, it is not playing.
  await page.keyboard.press('Control+z');
  await expect(marks(page)).toHaveAttribute('aria-pressed', 'false');
});

test('under the performance lock a mark does nothing: the tap turns the page, and the lock stops a mark that plays', async ({ page }) => {
  await listen(page);
  await seed(page, [tempo('a', 132, RIGHT)]);
  const spot = await at(page, RIGHT);
  await page.mouse.click(...spot);
  await plays(page, 132);
  // Pressed and held, the lock comes on.
  await page.getByRole('button', { name: /^Performance lock/ }).hover();
  await page.mouse.down();
  await expect(page.locator('.app.is-locked')).toHaveCount(1);
  await page.mouse.up();
  await expect(strip(page)).toHaveCount(0);
  await expect(marks(page)).toHaveAttribute('aria-pressed', 'false');
  const heard = (await beats(page)).length;

  // The page is laid out afresh without the bars, so the mark is looked for again.
  await page.mouse.click(...(await at(page, RIGHT)));
  await onPage(page, '2');
  await expect(strip(page)).toHaveCount(0);
  await page.keyboard.press('ArrowLeft');
  await onPage(page, '1');
  await expect(marks(page)).toHaveAttribute('aria-pressed', 'false');
  expect(await starts(page)).toBe(1);
  // Nothing more was scheduled once the lock was on (a beat or two were on their way already).
  expect((await beats(page)).length).toBeLessThanOrEqual(heard + 1);

  // Unlocked, it plays again.
  await page.locator('.lock-badge').hover();
  await page.mouse.down();
  await expect(page.locator('.app.is-locked')).toHaveCount(0);
  await page.mouse.up();
  await page.mouse.click(...(await at(page, RIGHT)));
  await expect(marks(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await pagesShown(page)).toBe('1');
});

test('in the scrolling layout a tap on a mark plays it and scrolls nowhere', async ({ page }) => {
  await listen(page);
  await seed(page, [tempo('fast', 132, RIGHT)]);
  await chooseSetting(page, 'Layout', 'Scroll');
  const mark = page.getByRole('button', { name: 'Tempo mark, 132 beats a minute' });
  await expect(mark).toBeVisible();
  const box = (await mark.boundingBox())!;
  const scrolled = () => page.locator('.scroller').evaluate((el) => el.scrollTop);
  const before = await scrolled();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(mark).toHaveAttribute('aria-pressed', 'true');
  await expect(strip(page)).toBeVisible();
  await plays(page, 132);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect(mark).toHaveAttribute('aria-pressed', 'false');
  await expect(strip(page)).toHaveCount(0);
  await page.waitForTimeout(400);
  expect(await scrolled()).toBe(before);
});

test('an exported page has the mark as a note drawn on it and plain words', async ({ page }) => {
  await seed(page, [tempo('a', 96, { x: 300, y: 28, color: RED })]);
  const { bytes } = await exportPdf(page, 'current');
  const shape = tempoShape({ x: 300, y: 28, bpm: 96 });
  const found = (await words(bytes)).find((w) => w.text === '= 96');
  expect(found, 'the tempo among the words of the page').toBeTruthy();
  // Where the screen has it. A PDF counts from the bottom of the page.
  expect(found!.x).toBeCloseTo(shape.textX, 0);
  expect(found!.y).toBeCloseTo(842 - shape.baseline, 0);
  expect(found!.size).toBeCloseTo(shape.size, 0);
});

test('a mark is found by its number', async ({ page }) => {
  await seed(page, [tempo('a', 96)], {}, 3);
  await page.keyboard.press('Control+f');
  const field = page.getByRole('searchbox', { name: 'Find in this score' });
  await expect(field).toBeFocused();
  // No page of the fixture has that number printed on it.
  await field.fill('= 96');
  const results = page.locator('.drawer .row');
  await expect(results).toHaveCount(1);
  await expect(results).toContainText('♩ = 96');
  await expect(results).toContainText('Page 3, your tempo mark');
});

test('on a score with its own marking size the mark is drawn at that size, and saved as it was', async ({ page }) => {
  await seed(page, [tempo('a', 96), tempo('b', 60, { ...RIGHT, scale: 0.777 })], { markScale: 1.37 });
  const onScreen = (await page.locator('.stage .ink-main').boundingBox())!.width / 595;
  for (const [n, scale] of [1.37, 0.777 * 1.37].entries()) {
    const { box, size } = tempoShape({ x: 0, y: 0, bpm: 96, scale });
    // The ring around it is drawn half inside its box and half outside.
    expect((await marks(page).nth(n).locator('rect').boundingBox())!.height / onScreen).toBeCloseTo(box.y1 - box.y0 + size * 0.05, 0);
  }
  // Marking the page saves what was drawn, and leaves the tempo marks as they were, to the last digit.
  await take(page, 'p');
  await drag(page, [300, 500], [420, 560]);
  await expect.poll(async () => (await storedItems(page, 1)).length).toBe(3);
  expect((await storedItems(page, 1)).slice(0, 2)).toEqual([tempo('a', 96), tempo('b', 60, { ...RIGHT, scale: 0.777 })]);
});

for (const paper of ['Sepia', 'Night']) {
  test(`on ${paper.toLowerCase()} paper the mark shows, idle and playing`, async ({ page }) => {
    await seed(page, [tempo('slow', 60, LEFT), tempo('fast', 132, { ...RIGHT, color: RED })]);
    await chooseSetting(page, 'Page colour', paper);
    await page.mouse.click(...(await at(page, RIGHT)));
    await expect(marks(page).last()).toHaveAttribute('aria-pressed', 'true');
    await expect(strip(page)).toBeVisible();
    await page.mouse.click(...(await at(page, RIGHT)));
    await expect(strip(page)).toHaveCount(0);
  });
}

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });

  test('the card fits the screen with buttons large enough for a finger, and the mark plays when tapped', async ({ page }) => {
    await listen(page);
    await openScore(page);
    await tempoTool(page);
    await page.mouse.click(...(await at(page, { x: 300, y: 42 })));
    await expect(card(page)).toBeVisible();
    await expect(card(page)).toBeInViewport({ ratio: 1 });
    for (const name of ['Slower', 'Faster', 'Tap tempo', 'Done', 'Cancel']) {
      const box = (await card(page).getByRole('button', { name }).boundingBox())!;
      expect(Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(42);
    }
    await card(page).getByRole('button', { name: 'Faster' }).tap();
    await card(page).getByRole('button', { name: 'Done' }).tap();
    await expect(marks(page)).toHaveText('= 81');
    await stopAnnotating(page);
    await page.touchscreen.tap(...(await at(page, { x: 300, y: 42 })));
    await expect(marks(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(strip(page)).toBeVisible();
    await plays(page, 81);
    expect(await pagesShown(page)).toBe('1');
    await page.touchscreen.tap(...(await at(page, { x: 300, y: 42 })));
    await expect(strip(page)).toHaveCount(0);
  });
});
