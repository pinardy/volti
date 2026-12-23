import { applyLevels, filterOf, levelsOf, type Levels } from './levels';
import { onDocClosed } from './pdf';
import { useStore } from './store';

/**
 * A faint copy cleaned up for reading, for the scores that have this switched on: whiter paper and darker notes.
 * The PDF is not changed, only how its pages are shown.
 *
 * A page turn must not wait for this. So a page's levels are read once, from a few pixels of the first picture
 * drawn of it, and the picture itself is left alone: it is shown through a filter made from those levels
 * (`cleanUpOf`). Drawing the same page again, sharper for a zoom, costs nothing more. Only small or rare
 * pictures have their pixels changed (`cleanCanvas`): a thumbnail, a page on its way to the printer.
 */

/** The long side of the copy that is read, in pixels. */
const SAMPLE = 400;
/** The rim of the page that is not read: a photocopier leaves black edges there, which are not print. */
const RIM = 0.04;

export const isCleanedUp = (scoreId: string) => !!useStore.getState().scores[scoreId]?.cleanUp;

let scratch: CanvasRenderingContext2D | null = null;

/** Pixels from all over a picture of a page. Each is a real pixel of it, not a blend of several, so thin lines keep their true level. */
function sample(canvas: HTMLCanvasElement): Uint8ClampedArray {
  if (!canvas.width || !canvas.height) return new Uint8ClampedArray(0);
  scratch ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const x = Math.round(canvas.width * RIM);
  const y = Math.round(canvas.height * RIM);
  const w = canvas.width - 2 * x;
  const h = canvas.height - 2 * y;
  const k = Math.min(1, SAMPLE / Math.max(w, h));
  const small = scratch.canvas;
  small.width = Math.max(1, Math.round(w * k));
  small.height = Math.max(1, Math.round(h * k));
  scratch.imageSmoothingEnabled = false;
  scratch.drawImage(canvas, x, y, w, h, 0, 0, small.width, small.height);
  return scratch.getImageData(0, 0, small.width, small.height).data;
}

/** Each page's levels, read once. Null for a page that needs no cleaning. */
const known = new Map<string, Levels | null>();

onDocClosed((scoreId) => {
  for (const key of [...known.keys()]) if (key.startsWith(`${scoreId}:`)) known.delete(key);
});

/** A page's levels as far as its picture can be read. A tablet short of memory may refuse: the page is then shown as it is. */
function read(canvas: HTMLCanvasElement): Levels | null {
  try {
    return levelsOf(sample(canvas));
  } catch {
    return null;
  }
}

function levelsFor(scoreId: string, page: number, canvas: HTMLCanvasElement): Levels | null {
  const key = `${scoreId}:${page}`;
  let levels = known.get(key);
  if (levels === undefined && canvas.width && canvas.height) {
    levels = read(canvas);
    known.set(key, levels);
  }
  return levels ?? null;
}

/**
 * The CSS filter to show a picture of a page through, or '' to show it as it is: the score is not cleaned up,
 * or this page needs nothing. Set it on the canvas before the canvas goes on screen, so the page is never seen uncleaned.
 */
export function cleanUpOf(scoreId: string, page: number, canvas: HTMLCanvasElement): string {
  if (!isCleanedUp(scoreId)) return '';
  const levels = levelsFor(scoreId, page, canvas);
  return levels ? filterOf(levels) : '';
}

/** Read a page's levels as soon as it is drawn, ahead of the turn that will show it, so the turn itself has nothing left to do. */
export function readAhead(scoreId: string, page: number, canvas: HTMLCanvasElement) {
  if (isCleanedUp(scoreId)) levelsFor(scoreId, page, canvas);
}

/** Rows cleaned at a go, so that a page for the printer does not need its pixels in memory twice over. */
const BAND = 512;

function clean(canvas: HTMLCanvasElement, levels: Levels | null) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!levels || !ctx) return;
  for (let y = 0; y < canvas.height; y += BAND) {
    const band = ctx.getImageData(0, y, canvas.width, Math.min(BAND, canvas.height - y));
    applyLevels(band.data, levels);
    ctx.putImageData(band, 0, y);
  }
}

/** Clean a picture itself, pixel by pixel, from its own levels. Too slow for a page turn; for thumbnails and printing. */
export function cleanCanvas(canvas: HTMLCanvasElement) {
  clean(canvas, read(canvas));
}

/**
 * Clean a picture of part of a page, if its score is cleaned up: for bars sent to someone as a picture, who should get
 * them as they are read here. The levels are the whole page's where they are known, so the part looks as it does on the page.
 */
export function cleanPart(scoreId: string, page: number, canvas: HTMLCanvasElement) {
  if (!isCleanedUp(scoreId)) return;
  const key = `${scoreId}:${page}`;
  clean(canvas, known.has(key) ? (known.get(key) ?? null) : read(canvas));
}
