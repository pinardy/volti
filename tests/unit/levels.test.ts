import { describe, expect, it } from 'vitest';
import { applyLevels, curve, filterOf, levelsOf, type Levels } from '../../src/levels';
import { applyChanges } from '../../src/merge';
import { otsuOf } from '../../src/scan';

type Rgb = [number, number, number];

/** A page of `size` by `size` pixels: paper, with print on every fourth row for a tenth of the page, both a little uneven. */
function page({ paper, ink, grain = 0, size = 200, extra = [] }: { paper: Rgb; ink: Rgb; grain?: number; size?: number; extra?: { share: number; colour: Rgb }[] }) {
  let seed = 7;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const row = Math.floor(i / size);
    const printed = row % 4 === 0 && i % size < size * 0.4;
    const wobble = Math.round((random() - 0.5) * 2 * grain);
    data.set([...(printed ? ink : paper).map((v) => v + wobble), 255], i * 4);
  }
  let at = size * (size - 20);
  for (const { share, colour } of extra) for (let n = 0; n < share * size * size; n++) data.set([...colour, 255], at++ * 4);
  return data;
}

const cleaned = (data: Uint8ClampedArray, levels: Levels, pixel: number) => {
  const copy = data.slice();
  applyLevels(copy, levels);
  return [...copy.slice(pixel * 4, pixel * 4 + 3)];
};

/** The first pixel of print, and one of paper on the row below it. */
const INK = 0;
const PAPER = 200;

describe('the levels of a page', () => {
  it('finds the paper and the print of a grey photocopy', () => {
    const levels = levelsOf(page({ paper: [190, 190, 190], ink: [90, 90, 90], grain: 8 }))!;
    expect(levels.grey).toBe(true);
    // Below the lightest paper, grain and all, and near the print.
    expect(levels.white).toBeGreaterThan(150);
    expect(levels.white).toBeLessThan(182);
    expect(levels.black).toBeGreaterThanOrEqual(80);
    expect(levels.black).toBeLessThanOrEqual(98);
  });

  it('leaves a clean page alone', () => {
    expect(levelsOf(page({ paper: [255, 255, 255], ink: [0, 0, 0] }))).toBeNull();
    // Black print has grey at its edges: this is still a clean page.
    expect(levelsOf(page({ paper: [255, 255, 255], ink: [0, 0, 0], extra: [{ share: 0.04, colour: [128, 128, 128] }, { share: 0.02, colour: [200, 200, 200] }] }))).toBeNull();
    expect(levelsOf(page({ paper: [255, 255, 255], ink: [255, 255, 255] }))).toBeNull();
    expect(levelsOf(new Uint8ClampedArray(0))).toBeNull();
  });

  it('darkens faint print on paper that is white already', () => {
    const levels = levelsOf(page({ paper: [255, 255, 255], ink: [130, 130, 130], grain: 3 }))!;
    expect(levels.white).toBe(255);
    expect(levels.black).toBeGreaterThan(110);
    expect(levels.black).toBeLessThan(140);
  });

  it('does not turn the grain of an empty page into print', () => {
    const data = page({ paper: [190, 190, 190], ink: [190, 190, 190], grain: 8 });
    const to = curve(levelsOf(data)!);
    // Nearly all of the page is white, and its darkest grain is a light grey at most.
    expect(to[186]).toBe(255);
    expect(to[182]).toBeGreaterThan(200);
  });

  it('makes yellowed paper white, by making the page grey', () => {
    const data = page({ paper: [222, 205, 170], ink: [60, 50, 40], grain: 4 });
    const levels = levelsOf(data)!;
    expect(levels.grey).toBe(true);
    expect(cleaned(data, levels, PAPER)).toEqual([255, 255, 255]);
    expect(Math.max(...cleaned(data, levels, INK))).toBeLessThan(30);
  });

  it('keeps colour that is on the page, and still makes the paper white', () => {
    const data = page({ paper: [222, 205, 170], ink: [60, 50, 40], grain: 4, extra: [{ share: 0.004, colour: [200, 40, 40] }, { share: 0.004, colour: [50, 75, 190] }] });
    const levels = levelsOf(data)!;
    expect(levels.grey).toBe(false);
    expect(cleaned(data, levels, PAPER)).toEqual([255, 255, 255]);
    const to = curve(levels);
    // Red is still red and blue still blue.
    expect([to[200], to[40], to[40]]).toEqual([255, 0, 0]);
    expect(to[190]).toBe(255);
    expect(to[75]).toBeLessThan(80);
  });

  it('keeps the colour of coloured paper', () => {
    const data = page({ paper: [250, 225, 120], ink: [20, 20, 20] });
    const levels = levelsOf(data);
    const [r, g, b] = levels ? cleaned(data, levels, PAPER) : [250, 225, 120];
    expect(r).toBeGreaterThan(g + 15);
    expect(g).toBeGreaterThan(b + 60);
  });

  it('leaves a dark cover and a picture alone', () => {
    expect(levelsOf(page({ paper: [40, 80, 160], ink: [255, 255, 255] }))).toBeNull();
    const picture = new Uint8ClampedArray(256 * 40 * 4);
    for (let i = 0; i < 256 * 40; i++) picture.set([i % 256, (i * 7) % 256, 255 - (i % 256), 255], i * 4);
    expect(levelsOf(picture)).toBeNull();
  });
});

describe('the curve between two levels', () => {
  const levels: Levels = { black: 90, white: 180, grey: true };

  it('is black up to the print, white from the paper, and a straight ramp between', () => {
    const to = curve(levels);
    expect([to[0], to[90], to[180], to[255]]).toEqual([0, 0, 255, 255]);
    expect(to[135]).toBe(128);
    // Soft edges keep their shape: equal steps in, equal steps out.
    expect(to[150] - to[120]).toBe(to[165] - to[135]);
    for (let level = 1; level < 256; level++) expect(to[level]).toBeGreaterThanOrEqual(to[level - 1]);
  });

  it('is the same curve as a CSS filter', () => {
    for (const each of [levels, { black: 0, white: 200, grey: false }, { black: 40, white: 255, grey: false }, { black: 60, white: 110, grey: true }, { black: 150, white: 240, grey: false }]) {
      const [, b, , k = '1'] = /brightness\(([\d.]+)\)( contrast\(([\d.]+)\))?/.exec(filterOf(each))!;
      const to = curve(each);
      for (let level = 0; level < 256; level++) {
        // As a browser works them out: each step clamped to between 0 and 1.
        const bright = Math.min(1, (level / 255) * Number(b));
        const out = Math.max(0, Math.min(1, (bright - 0.5) * Number(k) + 0.5)) * 255;
        expect(Math.abs(out - to[level])).toBeLessThan(1);
      }
    }
    expect(filterOf(levels)).toMatch(/^grayscale\(1\) brightness/);
    expect(filterOf({ black: 0, white: 200, grey: false })).toBe('brightness(1.275)');
  });

  it('cleans pixels in place, in grey or in colour', () => {
    const grey = new Uint8ClampedArray([200, 180, 150, 255, 90, 90, 90, 255]);
    applyLevels(grey, levels);
    expect([...grey]).toEqual([255, 255, 255, 255, 0, 0, 0, 255]);
    const colour = new Uint8ClampedArray([200, 135, 60, 255]);
    applyLevels(colour, { ...levels, grey: false });
    expect([...colour]).toEqual([255, 128, 0, 255]);
  });
});

describe('the threshold between dark and light', () => {
  it('lies between the two', () => {
    const hist = new Uint32Array(256);
    hist[40] = 100;
    hist[60] = 50;
    hist[200] = 900;
    const split = otsuOf(hist, 1050);
    expect(split).toBeGreaterThanOrEqual(60);
    expect(split).toBeLessThan(200);
  });
});

describe('a score that is shown cleaned up', () => {
  const score = { id: 's', name: 'Part', lastPage: 1 };
  it('takes the switch although it was stored before there was one', () => expect(applyChanges(score, [{ before: score, after: { ...score, cleanUp: true } }])).toEqual({ ...score, cleanUp: true }));
  it('keeps what another window changed meanwhile, either way round', () => {
    expect(applyChanges({ ...score, lastPage: 7 }, [{ before: score, after: { ...score, cleanUp: true } }])).toEqual({ ...score, lastPage: 7, cleanUp: true });
    expect(applyChanges({ ...score, cleanUp: true }, [{ before: score, after: { ...score, lastPage: 3 } }])).toEqual({ ...score, lastPage: 3, cleanUp: true });
    expect(applyChanges({ ...score, cleanUp: true, lastPage: 7 }, [{ before: { ...score, cleanUp: true }, after: { ...score, cleanUp: false } }])).toEqual({ ...score, cleanUp: false, lastPage: 7 });
  });
});
