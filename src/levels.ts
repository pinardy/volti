import { otsuOf } from './scan';

/**
 * Cleaning up a faint copy: a part that is a photocopy of a photocopy, grey notes on grey paper.
 *
 * The page is read for two levels, the paper's and the print's, and everything between them is
 * stretched to run from black to white. It is a straight ramp, not a threshold: a pixel halfway
 * between print and paper stays halfway, so soft edges, slurs and small print keep their shape.
 *
 * Nothing here touches the screen, so it can be tested without one. `cleanUp.ts` reads the pages.
 */
export interface Levels {
  /** The level, 0 to 255, that becomes black, and all below it. */
  black: number;
  /** The level that becomes white, and all above it. */
  white: number;
  /** Whether the page is made grey first. A page with no colour of its own is, so that yellowed paper comes out white. */
  grey: boolean;
}

/** Print fainter than this many levels below its paper is not stretched further, or the grain of a blank page would turn into print. */
const MIN_RANGE = 40;
/** Paper darker than this is no paper: a dark cover, or a negative. */
const DARKEST_PAPER = 96;
/** The top half of the page's levels is paper alone. If it is spread wider than this, the page is a picture. */
const WIDEST_PAPER = 32;
/** Paper with more colour than this (its strongest channel over its weakest) is a coloured page, and keeps its colour. */
const TINTED = 64;
/** A pixel this much more colourful than the paper is colour on the page, such as a marking in red pencil. */
const COLOURFUL = 48;
/** With more than this share of such pixels, the page keeps its colours. */
const COLOUR_SHARE = 0.0005;
/** Paper this light is white already, and print this dark is black. */
const WHITE_ENOUGH = 250;
const BLACK_ENOUGH = 12;
/** On white paper, print with a core as dark as this is as it should be. */
const DARK_CORE = 40;

/** How light a pixel is, weighted as the `grayscale()` filter weighs red, green and blue, so both ways of cleaning agree. */
const lightness = (r: number, g: number, b: number) => (r * 54 + g * 183 + b * 19) >> 8;

/** The level below which `count` of the pixels in `hist` lie, looking from `from` upwards. */
function levelAt(hist: ArrayLike<number>, count: number, from = 0, to = 255) {
  let seen = 0;
  for (let level = from; level <= to; level++) {
    seen += hist[level];
    if (seen && seen >= count) return level;
  }
  return to;
}

/**
 * The levels of a page, from its pixels (red, green, blue and alpha for each). Null for a page that is
 * best left as it is: one already clean, or one that is not print on paper at all.
 */
export function levelsOf(rgba: ArrayLike<number>): Levels | null {
  const pixels = rgba.length >> 2;
  if (!pixels) return null;
  const light = new Uint32Array(256);
  const colour = new Uint32Array(256);
  // The colour of the pixels at each lightness, added up, to find the colour of the paper.
  const sums = [new Float64Array(256), new Float64Array(256), new Float64Array(256)];
  for (let i = 0; i < pixels * 4; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const l = lightness(r, g, b);
    light[l]++;
    sums[0][l] += r;
    sums[1][l] += g;
    sums[2][l] += b;
    colour[Math.max(r, g, b) - Math.min(r, g, b)]++;
  }

  // Most of a page of music is paper, so the middle pixel is paper, and the lighter half is paper with no print in it.
  // How far that half spreads says how uneven the paper is: grain, speckle, a shadow towards the spine.
  const paper = levelAt(light, pixels / 2);
  const spread = levelAt(light, pixels * 0.9) - paper;
  if (paper < DARKEST_PAPER || spread > WIDEST_PAPER) return null;
  // The darker half of the paper spreads as far the other way. Below that is print, and the soft edges of print.
  const paperFoot = paper - 2 * spread - 2;

  // The print: of all that is darker than paper, the darker lot (the lighter lot is its soft edges), and the middle of that.
  const rest = Uint32Array.from(light, (count, level) => (level < paperFoot ? count : 0));
  const printed = rest.reduce((a, b) => a + b, 0);
  const darker = rest.subarray(0, otsuOf(rest, printed) + 1).reduce((a, b) => a + b, 0);
  const ink = printed ? levelAt(rest, (darker || printed) / 2) : 0;
  let white = paperFoot;
  const margin = paper - white;

  // The paper's own colour, and how much of the page is more colourful than that.
  let count = 0;
  const tone = [0, 0, 0];
  for (let level = white; level < 256; level++) {
    count += light[level];
    for (let c = 0; c < 3; c++) tone[c] += sums[c][level];
  }
  const [r, g, b] = tone.map((sum) => sum / count);
  const tint = Math.max(r, g, b) - Math.min(r, g, b);
  let colourful = 0;
  for (let c = Math.ceil(tint + COLOURFUL); c < 256; c++) colourful += colour[c];
  const grey = tint <= TINTED && colourful < pixels * COLOUR_SHARE;
  // Coloured paper keeps its colour: only its strongest channel is taken up to white. On a page with colour
  // on it, each channel of the paper must reach white by itself, so the weakest one sets the level.
  if (tint > TINTED) white = Math.round(Math.max(r, g, b) - margin);
  else if (!grey) white = Math.min(white, Math.round(Math.min(r, g, b) - margin));

  let black = Math.max(0, Math.min(ink, white - MIN_RANGE));
  if (white >= WHITE_ENOUGH) {
    white = 255;
    // On white paper, grey print is darkened only if none of it is black: the soft edges of black print are grey too.
    if (!printed || levelAt(rest, printed * 0.05) <= DARK_CORE) black = 0;
  }
  if (black <= BLACK_ENOUGH) black = 0;
  return black === 0 && white === 255 ? null : { black, white, grey };
}

/** What each level becomes: black up to `black`, white from `white`, and a straight ramp between. */
export function curve({ black, white }: Levels): Uint8Array {
  return Uint8Array.from({ length: 256 }, (_, level) => Math.max(0, Math.min(255, Math.round(((level - black) * 255) / (white - black)))));
}

/**
 * The same curve as a CSS filter, which the device's graphics chip applies as the page is put on screen:
 * no pixel of the page is touched, so a page turn takes no longer. `brightness(b)` multiplies a level
 * (taken as 0 to 1) by b, and `contrast(k)` then stretches it by k about the middle. With b = 1 / (white + black)
 * and k = 1 + 2 × black / (white − black) the two together are exactly (level − black) / (white − black).
 */
export function filterOf({ black, white, grey }: Levels): string {
  const lo = black / 255;
  const hi = white / 255;
  const steps = [grey ? 'grayscale(1)' : '', `brightness(${+(1 / (hi + lo)).toFixed(4)})`, black ? `contrast(${+(1 + (2 * lo) / (hi - lo)).toFixed(4)})` : ''];
  return steps.filter(Boolean).join(' ');
}

/** Clean pixels in place, for a picture that is not shown through a filter: a thumbnail, a page to print. */
export function applyLevels(rgba: Uint8ClampedArray, levels: Levels) {
  const to = curve(levels);
  for (let i = 0; i < rgba.length; i += 4) {
    if (levels.grey) rgba[i] = rgba[i + 1] = rgba[i + 2] = to[lightness(rgba[i], rgba[i + 1], rgba[i + 2])];
    else {
      rgba[i] = to[rgba[i]];
      rgba[i + 1] = to[rgba[i + 1]];
      rgba[i + 2] = to[rgba[i + 2]];
    }
  }
}
