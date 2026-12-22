import { layerOf, type Item } from './types';

/**
 * Bars brought forward. Some page turns come where both hands are busy, while a few bars earlier there is a rest.
 * The bars after the rest are boxed, and are then also shown at the top of the next page: turn at the rest, read on.
 */
export interface CarriedBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The boxed bars on a page, in the order they are read: down the page, and along a line of music. */
export function carriesOn(items: Item[] | undefined, hidden: ReadonlySet<string>): CarriedBox[] {
  return (items ?? [])
    .flatMap((i) => (i.type === 'carry' && !hidden.has(layerOf(i)) ? [{ x: i.x, y: i.y, w: i.w, h: i.h }] : []))
    .sort((a, b) => (Math.abs(a.y - b.y) > Math.min(a.h, b.h) / 2 ? a.y - b.y : a.x - b.x));
}
