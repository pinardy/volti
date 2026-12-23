import { eraseFromStroke, hits, pathD, polylineD, type Box } from './geometry';
import { PAPER_WHITE } from './tools';
import type { Item, StrokeItem } from './types';

/**
 * White-out covers what is printed (a fingering burnt into a scan, an editor's bowing), so that something
 * else can be written there. It is a marking like any other, and the PDF is never changed. Wherever markings
 * are drawn, on screen, in an export and in print, it lies over the printed page and under every other marking.
 */
export type Whiteout = StrokeItem & { tool: 'whiteout' };
export const isWhiteout = (item: Item): item is Item & Whiteout => item.type === 'stroke' && item.tool === 'whiteout';

/** Markings in the order they are drawn, bottom first: white-out lies under the rest, whichever was made first. */
export function bottomUp<T extends Item>(items: readonly T[]): T[] {
  return [...items.filter(isWhiteout), ...items.filter((i) => !isWhiteout(i))];
}

/** The marking on top at this point, as it looks: what is written on white-out is found before the white-out under it. */
export function topmostAt(items: readonly Item[], x: number, y: number, radius: number, wanted: (item: Item) => boolean = () => true): Item | undefined {
  return bottomUp(items)
    .reverse()
    .find((item) => wanted(item) && hits(item, x, y, radius));
}

/** One rub of the eraser, from when it touches the page until it lifts. */
export interface Rub {
  /** The markings as they were when the rub began. */
  from: Item[];
  /** What is left of them by now. */
  working: Item[];
  /** Erase part of a line where the eraser passes, not the whole marking. */
  part: boolean;
  /** This rub has taken something that was written. */
  wrote: boolean;
}

/** What the eraser at this point leaves of those markings it may take, or null when it touches none of them. */
function erased(items: Item[], x: number, y: number, radius: number, part: boolean, newId: () => string, may: (item: Item) => boolean): Item[] | null {
  const next: Item[] = [];
  let changed = false;
  for (const item of items) {
    if (!may(item)) next.push(item);
    else if (part && item.type === 'stroke') {
      const pieces = eraseFromStroke(item, x, y, radius, newId);
      if (pieces) {
        next.push(...pieces);
        changed = true;
      } else next.push(item);
    } else if (hits(item, x, y, radius)) changed = true;
    else next.push(item);
  }
  return changed ? next : null;
}

/**
 * The eraser comes to (x, y). True when that changed what is left.
 *
 * What is written goes first. A rub that takes any writing leaves the white-out alone, and puts back what it
 * had already taken of it: rubbing out a fingering written on white-out must not bring back the printed one
 * under it. A rub that touches only white-out removes it.
 */
export function rubAt(rub: Rub, x: number, y: number, radius: number, newId: () => string): boolean {
  // Until something written goes, it is all as it was at the start, and so is the white-out in `from`.
  const written = erased(rub.wrote ? rub.working : rub.from, x, y, radius, rub.part, newId, (i) => !isWhiteout(i));
  if (written) {
    rub.wrote = true;
    rub.working = written;
    return true;
  }
  const cover = rub.wrote ? null : erased(rub.working, x, y, radius, rub.part, newId, isWhiteout);
  if (cover) rub.working = cover;
  return !!cover;
}

/** The path of a white-out stroke, as the screen draws it. */
export const whiteoutD = (item: StrokeItem) => (item.straight ? polylineD(item.points) : pathD(item.points));

/**
 * Paint the white-out onto a picture of part of the printed page, as it lies on the page. `box` is the part
 * of the page the picture shows, in points, and `scale` how many pixels of the picture a point is.
 */
export function paintWhiteout(canvas: HTMLCanvasElement, items: readonly Item[], box: Box, scale: number) {
  const cover = items.filter(isWhiteout);
  const ctx = cover.length ? canvas.getContext('2d') : null;
  if (!ctx) return;
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, -box.x0 * scale, -box.y0 * scale);
  ctx.strokeStyle = PAPER_WHITE;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const item of cover) {
    ctx.lineWidth = item.width;
    ctx.stroke(new Path2D(whiteoutD(item)));
  }
  ctx.restore();
}
