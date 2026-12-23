import { describe, expect, it } from 'vitest';
import { MAX_PIXELS, caption, pictureName, pictureSize, placeBy } from '../../src/passage';
import type { Place } from '../../src/types';

describe('how large the picture of a passage is', () => {
  it('gives a full line of music 1600 pixels across', () => {
    const size = pictureSize(555, 90, 1.38);
    expect(size.width).toBe(1600);
    expect(size.scale).toBeCloseTo(1600 / 555);
  });
  it('is at least twice as sharp as the screen, however far the page is zoomed in', () => {
    expect(pictureSize(200, 60, 1.38).scale).toBeGreaterThanOrEqual(2.76);
    const zoomed = pictureSize(200, 60, 5);
    expect(zoomed.scale).toBe(10);
    expect(zoomed.width).toBe(2000);
  });
  it('does not blow a very small box up without end', () => {
    expect(pictureSize(20, 12, 1.38).scale).toBe(8);
  });
  it.each([
    [595, 842, 4],
    [1191, 842, 3],
    [2000, 300, 6],
    [300, 2000, 6],
  ])('never passes 8 megapixels, caption included (%i by %i points at %i to a point)', (w, h, onScreen) => {
    const { scale, width, height, strip } = pictureSize(w, h, onScreen);
    expect(width * (height + strip)).toBeLessThanOrEqual(MAX_PIXELS);
    expect(width * (height + strip)).toBeGreaterThan(MAX_PIXELS * 0.97);
    expect(scale).toBeLessThan(2 * onScreen);
    expect(width).toBe(Math.ceil(w * scale));
    expect(height).toBe(Math.ceil(h * scale));
  });
  it('leaves room for a caption that can be read', () => {
    const wide = pictureSize(555, 90, 1.38);
    expect(wide.text).toBe(40);
    expect(wide.strip).toBe(88);
    const narrow = pictureSize(40, 300, 1.38);
    expect(narrow.text).toBe(16);
    expect(narrow.strip).toBeGreaterThan(narrow.text * 2);
  });
});

describe('the bar or letter named with a passage', () => {
  let id = 0;
  const mark = (label: string, x: number, y: number, page = 7): Place => ({ id: String(id++), label, page, x, y });
  const box = { x0: 200, y0: 300, x1: 500, y1: 360 };
  it('is the one marked in the box', () => {
    expect(placeBy([mark('A', 60, 100), mark('C', 320, 310), mark('D', 450, 330)], 7, box)).toEqual({ label: 'C', inside: true });
  });
  it('is a letter just above the box too, where letters are printed', () => {
    expect(placeBy([mark('C', 210, 280)], 7, box)).toEqual({ label: 'C', inside: true });
  });
  it('is otherwise the last one before the box: further up the page, or to its left on the same line', () => {
    expect(placeBy([mark('17', 60, 100), mark('25', 60, 200), mark('40', 60, 500)], 7, box)).toEqual({ label: '25', inside: false });
    expect(placeBy([mark('17', 60, 100), mark('33', 100, 320), mark('36', 560, 320)], 7, box)).toEqual({ label: '33', inside: false });
  });
  it('is none when nothing is marked on that page before the end of the box', () => {
    expect(placeBy([], 7, box)).toBeNull();
    expect(placeBy([mark('40', 60, 500), mark('36', 560, 320), mark('B', 60, 100, 6), mark('E', 300, 320, 8)], 7, box)).toBeNull();
  });
});

it('writes the score, the page and the place under a passage', () => {
  expect(caption('Brahms Symphony 2 - Violin I', 7, null)).toEqual({ name: 'Brahms Symphony 2 - Violin I', where: ', page 7' });
  expect(caption('Brahms Symphony 2 - Violin I', 7, { label: 'C', inside: true }).where).toBe(', page 7, at letter C');
  expect(caption('Brahms Symphony 2 - Violin I', 7, { label: '112', inside: false }).where).toBe(', page 7, after bar 112');
  expect(caption('Suite', 2, { label: 'Coda', inside: true }).where).toBe(', page 2, at Coda');
  expect(caption('  ', 1, null).name).toBe('Score');
});

describe('the name of the picture file', () => {
  it('is the score and the page', () => expect(pictureName('Brahms Symphony 2 - Violin I', 7)).toBe('Brahms Symphony 2 - Violin I, page 7.png'));
  it('keeps accents and other alphabets', () => expect(pictureName('Dvořák Šárka 交響曲', 12)).toBe('Dvořák Šárka 交響曲, page 12.png'));
  it('has nothing in it that a file system refuses', () => {
    expect(pictureName('Op. 18/1: "Allegro" <con brio>? *new*|v2\\', 3)).toBe('Op. 18 1 Allegro con brio new v2, page 3.png');
    expect(pictureName('a\tb\nc\u0000d', 1)).toBe('a b c d, page 1.png');
    expect(pictureName('..hidden. .', 1)).toBe('hidden, page 1.png');
  });
  it('is not endless, and never empty', () => {
    expect(pictureName('x'.repeat(300), 4)).toBe(`${'x'.repeat(80)}, page 4.png`);
    expect(pictureName(' /: ', 4)).toBe('Score, page 4.png');
  });
});
