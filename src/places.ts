import type { PagePoint, Place } from './types';

/** Bars and rehearsal letters marked on a score, and finding the way to one: "C", "112", "bar 112", "letter C". */

/** Order on the page: down, then across. Marks on the same line of music are seldom at exactly the same height. */
const before = (a: PagePoint, b: PagePoint) => a.page - b.page || (Math.abs(a.y - b.y) > 24 ? a.y - b.y : a.x - b.x);
export const inOrder = (places: Place[]) => [...places].sort(before);

const isNumber = (label: string) => /^\d+$/.test(label);
export const isBar = (place: Place) => isNumber(place.label);
/** How a mark is called: "bar 40", "letter C", or its own words. */
export const placeName = (label: string) => (isNumber(label) ? `bar ${label}` : /^([a-z])\1?$/i.test(label) ? `letter ${label}` : label);

/** What a new mark is most likely called: the letter after the one before it. Empty when there is nothing to go on. */
export function nextLabel(places: Place[], at: PagePoint): string {
  const last = inOrder(places).filter((p) => before(p, at) < 0).pop();
  const match = last && /^([A-Z])\1?$/.exec(last.label);
  if (!match) return '';
  const next = match[1] === 'Z' ? 'AA' : String.fromCharCode(match[1].charCodeAt(0) + 1).repeat(last.label.length);
  return places.some((p) => p.label === next) ? '' : next;
}

export interface Found {
  page: number;
  /** The mark to point out: the place itself, or the one to count on from. */
  spot?: PagePoint;
  /** What to say when the place itself is not marked. */
  hint?: string;
}

/**
 * Where something is. A bar that is not marked is worked out from the marked ones around it.
 * Bar numbers start again in a new movement, so of several answers the one nearest `here` is meant.
 */
export async function findPlace(places: Place[], query: string, here: number, pageCount: number, heightOf: (page: number) => Promise<number>): Promise<Found | null> {
  const asked = query.trim().toLowerCase();
  const toPage = /^(?:p|pg|page)\.?\s*(\d+)$/.exec(asked);
  if (toPage) return Number(toPage[1]) >= 1 && Number(toPage[1]) <= pageCount ? { page: Number(toPage[1]) } : null;
  const wanted = asked.replace(/^(rehearsal\s+)?(letter|figure|number|bar|measure)\s+(?=\S)/, '').replace(/^(bars?|mm?|b)\.?\s*(?=\d)/, '');
  if (!wanted) return null;
  const nearest = <T,>(list: T[], pageOf: (t: T) => number) => [...list].sort((a, b) => Math.abs(pageOf(a) - here) - Math.abs(pageOf(b) - here))[0];

  const all = inOrder(places);
  const exact = nearest(all.filter((p) => p.label.toLowerCase() === wanted), (p) => p.page);
  if (exact) return { page: exact.page, spot: exact };
  if (!isNumber(wanted)) return null;

  const bar = Number(wanted);
  type Mark = PagePoint & { bar: number; start?: boolean };
  const movements: Mark[][] = [];
  for (const p of all.filter(isBar)) {
    const mark = { page: p.page, x: p.x, y: p.y, bar: Number(p.label) };
    const last = movements[movements.length - 1];
    if (last && mark.bar > last[last.length - 1].bar) last.push(mark);
    else movements.push([mark]);
  }
  if (!movements.length || bar < 1) return null;
  // The first page starts at bar 1, whether or not anybody marked it.
  if (movements[0][0].bar > 1) movements[0].unshift({ page: 1, x: 0, y: 0, bar: 1, start: true });

  const fits = movements.flatMap((m): { from: Mark; to: Mark | null }[] => {
    const after = m.findIndex((x) => x.bar > bar);
    if (after === 0) return [];
    return after > 0 ? [{ from: m[after - 1], to: m[after] }] : [{ from: m[m.length - 1], to: null }];
  });
  const between = nearest(fits.filter((f) => f.to), (f) => f.from.page);
  if (between?.to) {
    const { from, to } = between;
    // Pages of music from the start of the score. The top and bottom tenth of a page hold none.
    const depth = async (m: Mark) => m.page - 1 + Math.max(0, Math.min(1, (m.y / (await heightOf(m.page)) - 0.1) / 0.8));
    const [a, b] = [await depth(from), await depth(to)];
    const page = Math.max(from.page, Math.min(to.page, Math.floor(a + ((b - a) * (bar - from.bar)) / (to.bar - from.bar)) + 1));
    if (page === from.page && !from.start) return { page, spot: from, hint: countOn(bar, from.bar) };
    return { page, hint: `Bar ${bar} should be about here, between bar ${from.bar} on page ${from.page} and bar ${to.bar} on page ${to.page}.` };
  }
  const past = nearest(fits, (f) => f.from.page);
  if (!past || past.from.start) return null;
  return { page: past.from.page, spot: past.from, hint: `${countOn(bar, past.from.bar)} It is the last one marked.` };
}

const countOn = (bar: number, from: number) => `Count on ${bar - from} ${bar - from === 1 ? 'bar' : 'bars'} from bar ${from}.`;
