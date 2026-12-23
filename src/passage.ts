import type { Box } from './geometry';
import { inOrder, placeName } from './places';
import type { Place } from './types';

/** A few bars sent as a picture: how large the picture is, what is written under it, and what the file is called. */

/** No picture is larger than this, so that a tablet can make it and a chat or a mail can take it. */
export const MAX_PIXELS = 8_000_000;
/** The long side of a line of music, in pixels: enough to read on a phone and to print. */
const LONG_SIDE = 1600;
/** A very small box is not blown up beyond this many pixels to a point: a scan holds no more. */
const FINEST = 8;

export interface PictureSize {
  /** Pixels to a point of the page. */
  scale: number;
  width: number;
  /** Of the passage alone. The strip with the caption comes under it. */
  height: number;
  /** The caption's strip and the size of its writing. */
  strip: number;
  text: number;
}

/**
 * How large to draw a box of `w` by `h` points that is `onScreen` pixels to a point on the screen:
 * at least twice as sharp as it is shown, and sharp enough for a line of music to be read anywhere,
 * but never more than MAX_PIXELS in all.
 */
export function pictureSize(w: number, h: number, onScreen: number): PictureSize {
  let scale = Math.max(2 * onScreen, Math.min(LONG_SIDE / Math.max(w, h), FINEST));
  for (;;) {
    const width = Math.ceil(w * scale);
    const height = Math.ceil(h * scale);
    const text = Math.round(Math.max(16, Math.min(44, width / 40)));
    const strip = Math.round(text * 2.2);
    const pixels = width * (height + strip);
    if (pixels <= MAX_PIXELS) return { scale, width, height, strip, text };
    scale *= Math.sqrt(MAX_PIXELS / pixels) * 0.999;
  }
}

/** A rehearsal letter sits above its bar, where a box drawn round the bars often leaves it out. */
const ABOVE = 30;

/**
 * The bar or letter to name with a passage: the first one marked in the box, or else the last one
 * marked on the page before the box begins. None when nothing is marked there.
 */
export function placeBy(places: Place[], page: number, box: Box): { label: string; inside: boolean } | null {
  const here = inOrder(places.filter((p) => p.page === page && p.label.trim()));
  const inside = here.find((p) => p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 - ABOVE && p.y <= box.y1);
  if (inside) return { label: inside.label.trim(), inside: true };
  // On a line further up, or on the box's own line to the left of it.
  const earlier = here.filter((p) => p.y < box.y0 - ABOVE || (p.y <= box.y1 && p.x < box.x0)).pop();
  return earlier ? { label: earlier.label.trim(), inside: false } : null;
}

/** What is written under the passage: "Brahms Symphony 2 - Violin I, page 7, after letter C". In two parts, so a long name can be shortened and the place kept. */
export function caption(name: string, page: number, place: { label: string; inside: boolean } | null): { name: string; where: string } {
  const by = place ? `, ${place.inside ? 'at' : 'after'} ${placeName(place.label)}` : '';
  return { name: name.replace(/\s+/g, ' ').trim() || 'Score', where: `, page ${page}${by}` };
}

/** A file name any device takes: "Brahms Symphony 2 - Violin I, page 7.png". */
export function pictureName(name: string, page: number): string {
  // No slashes, colons and the like, which Windows, Android and iPadOS each refuse some of, and no name that ends in a dot.
  const safe = name
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '');
  const short = Array.from(safe).slice(0, 80).join('').trim();
  return `${short || 'Score'}, page ${page}.png`;
}
