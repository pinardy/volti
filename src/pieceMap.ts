import { inOrder, isBar, placeName } from './places';
import type { Bookmark, Flag, Place } from './types';

/**
 * The page slider as a map of the piece: what is marked along its track, which letters have room
 * to show, what the bubble says about a page while dragging, and the page a drag is at. The marks
 * are drawn by components/SliderMap.tsx, and the drag is in components/BottomBar.tsx.
 */

/** What the map shows of a score. */
export interface Mapped {
  pageCount: number;
  places?: Place[];
  flags?: Flag[];
  bookmarks?: Bookmark[];
  cutPages?: number[];
}

/** A rehearsal letter, or anything else marked by name that is not a bar number. */
export interface LetterMark extends Place {
  /**
   * Where it is drawn, in pages along the track: its page or, when the page has several, a place
   * of its own in the page's stretch of the track.
   */
  at: number;
}

export interface PieceMap {
  count: number;
  /** From the start of the piece to its end. */
  letters: LetterMark[];
  letterPages: ReadonlySet<number>;
  /** The pages with a flag that is not ticked off. */
  flags: number[];
  bookmarks: number[];
  /** Pages cut whole, with neighbours joined into one stretch. */
  cuts: { from: number; to: number }[];
}

/** How wide the slider's thumb is, in pixels, as the styles make it. Its middle stops half of that short of either end of the slider. */
export const THUMB = 24;

/** How far along the track a page is, from 0 at the first page to 1 at the last. */
export const along = (page: number, count: number) => (count > 1 ? (page - 1) / (count - 1) : 0);

/** Where the middle of the thumb is for a page, in pixels from the left edge of a slider that is `width` wide. */
export const xOfPage = (page: number, count: number, width: number) => THUMB / 2 + along(page, count) * (width - THUMB);

/**
 * A page's stretch of the track reaches half way to the page on either side. Several letters on one page
 * share that stretch, in the order they are on the page. The first page has only the right half
 * of its stretch and the last page only the left half, so there the first (or the last) letter is at the page itself.
 */
function shift(nth: number, of: number, page: number, count: number) {
  if (of < 2) return 0;
  if (page === 1) return nth / of / 2;
  if (page === count) return -(of - 1 - nth) / of / 2;
  return (nth + 0.5) / of - 0.5;
}

const sorted = (pages: number[]) => [...new Set(pages)].sort((a, b) => a - b);

export function pieceMap({ pageCount: count, places = [], flags = [], bookmarks = [], cutPages = [] }: Mapped): PieceMap {
  const onAPage = (page: number) => page >= 1 && page <= count;
  const named = inOrder(places.filter((p) => onAPage(p.page) && p.label.trim() && !isBar(p)));
  const letters = named.map((place): LetterMark => {
    const together = named.filter((p) => p.page === place.page);
    return { ...place, label: place.label.trim(), at: place.page + shift(together.indexOf(place), together.length, place.page, count) };
  });
  const cuts: PieceMap['cuts'] = [];
  for (const page of sorted(cutPages.filter(onAPage))) {
    const last = cuts[cuts.length - 1];
    if (last && last.to === page - 1) last.to = page;
    else cuts.push({ from: page, to: page });
  }
  return {
    count,
    letters,
    letterPages: new Set(letters.map((l) => l.page)),
    flags: sorted(flags.filter((f) => !f.done && onAPage(f.page)).map((f) => f.page)),
    bookmarks: sorted(bookmarks.map((b) => b.page).filter(onAPage)),
    cuts,
  };
}

/** A letter is called "letter C". Anything else marked by name, such as "Coda", goes by its own words. */
const isLetter = (label: string) => placeName(label) !== label;

/**
 * What the bubble says is on a page, after the page's number: "letter C", "bar 97", "2 flags".
 * On a page with no letter it names the last one before it, "after letter C", unless a bookmark
 * (the start of another movement, as a rule) comes in between.
 */
export function wordsAt({ places = [], flags = [], bookmarks = [], cutPages = [] }: Mapped, page: number): string[] {
  const words = bookmarks.filter((b) => b.page === page).map((b) => (b.title === `Page ${page}` ? 'bookmark' : b.title));

  const marked = inOrder(places.filter((p) => p.label.trim()));
  const named = marked.filter((p) => !isBar(p));
  const here = named.filter((p) => p.page === page).map((p) => p.label.trim());
  const letters = here.filter(isLetter);
  if (letters.length > 1) words.push(`letters ${letters.join(', ')}`);
  else if (letters.length) words.push(placeName(letters[0]));
  words.push(...here.filter((label) => !isLetter(label)));
  if (!here.length) {
    const last = named.filter((p) => p.page < page).pop();
    if (last && !bookmarks.some((b) => b.page > last.page && b.page <= page)) words.push(`after ${placeName(last.label.trim())}`);
  }

  const bars = marked.filter((p) => isBar(p) && p.page === page).map((p) => Number(p.label));
  const [first, end] = [bars[0], bars[bars.length - 1]];
  if (bars.length) words.push(end > first ? `bars ${first} to ${end}` : placeName(String(first)));

  const open = flags.filter((f) => f.page === page && !f.done).length;
  if (open) words.push(open === 1 ? '1 flag' : `${open} flags`);
  if (cutPages.includes(page)) words.push('cut');
  return words;
}

/** The room kept between two letters on the track, in pixels. */
export const LABEL_GAP = 2;

/** Where a label's left edge is: the label is centred on its place, or as near to that as the ends of the track allow. */
export const labelLeft = (at: number, width: number, track: number) => Math.max(0, Math.min(track - width, at - width / 2));

/**
 * Which letters show where there is no room for all of them: going from the left, each one that keeps clear of
 * the one shown before it. So the earlier of two letters is the one that shows, and letters on every page thin out
 * to every second or third. `at` is the middle of a label's place in pixels, and the labels are in that order.
 * One that is wider than the track, or whose width is not known yet, does not show.
 */
export function labelsShown(labels: { at: number; width: number }[], track: number, gap = LABEL_GAP): boolean[] {
  let taken = -Infinity;
  return labels.map(({ at, width }) => {
    if (!(width > 0) || width > track) return false;
    const left = labelLeft(at, width, track);
    if (left < taken + gap) return false;
    taken = left + width;
    return true;
  });
}

/** A page with a letter is caught from this many pixels beyond its own stretch of the track. */
export const SNAP = 5;

/**
 * The page a drag is at, with the middle of the thumb `x` pixels from the left edge of the slider.
 * It is the nearest page, as on any slider, but a page with a letter reaches SNAP pixels further
 * towards the pages beside it: never more than a quarter of the way, so every page keeps at least half of its
 * stretch, and not at all once the pages are less than two pixels apart.
 */
export function pageAt(x: number, width: number, count: number, letterPages: ReadonlySet<number>): number {
  const step = count > 1 ? (width - THUMB) / (count - 1) : 0;
  if (!(step > 0)) return 1;
  const at = Math.max(1, Math.min(count, (x - THUMB / 2) / step + 1));
  const nearest = Math.round(at);
  if (step < 2 || letterPages.has(nearest)) return nearest;
  const beside = at < nearest ? nearest - 1 : nearest + 1;
  const reach = 0.5 + Math.min(SNAP, step / 4) / step;
  return letterPages.has(beside) && Math.abs(at - beside) <= reach ? beside : nearest;
}
