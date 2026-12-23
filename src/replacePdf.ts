import { checkItems } from './check';
import * as db from './db';
import type { StoredScore } from './db';
import { stretchItem } from './geometry';
import { applyChanges, rebase } from './merge';
import { afterReplace, orderOf } from './playOrder';
import type { Item, PagePoint, Score } from './types';

/**
 * Putting another PDF in a score's place: a corrected part, a cleaner scan. The score stays the one it
 * was, with everything marked on it. What is here is what that does to the score's record and markings;
 * choosing the file and saying what happened is in replacing.ts.
 */

/** The size of a page in points, as it is displayed. */
export interface Size {
  w: number;
  h: number;
}

/** Pages closer in size than this, in points, are the same paper, and their markings are left exactly as they are. */
const SAME_PT = 0.5;

const round = (n: number) => Math.round(n * 100) / 100;

/** A marking that is damaged, or of a kind only a newer version knows, cannot be stretched: it stays on its page as it is. */
const sound = (item: Item) => checkItems([item]).items.length > 0;

/**
 * A score's record and markings, made to fit another PDF. `now` is the size of every page of the new file,
 * `was` the size of the pages so far, as far as they are known, both from page 1.
 *
 * Everything stays on the page number it was on. Where a page has another size, what is on it is stretched
 * with it, so it stays over the same spot. What is on pages the new file does not have, or leads to them,
 * is left out. Margins are kept as fractions of the page, so they fit as they are.
 */
export function fitToPages({ score, records }: StoredScore, was: Size[], now: Size[], bytes: number): StoredScore {
  const pageCount = now.length;
  const within = (page: number) => page <= pageCount;
  const stretchOf = (page: number) => {
    const a = was[page - 1];
    const b = now[page - 1];
    if (!a || !b || !(a.w > 0 && a.h > 0) || (Math.abs(a.w - b.w) < SAME_PT && Math.abs(a.h - b.h) < SAME_PT)) return null;
    return { sx: b.w / a.w, sy: b.h / a.h };
  };
  const moved = <T extends PagePoint>(point: T): T => {
    const s = stretchOf(point.page);
    return s ? { ...point, x: round(point.x * s.sx), y: round(point.y * s.sy) } : point;
  };

  const { playOrder: _was, ...rest } = score;
  // The play order stays as it is where it still fits (see playOrder.ts).
  const played = afterReplace(orderOf(score), score.pageCount, pageCount).order;
  const next: Score = {
    ...rest,
    ...(played ? { playOrder: played } : {}),
    pageCount,
    bytes,
    lastPage: Math.min(score.lastPage || 1, pageCount),
    bookmarks: score.bookmarks.filter((b) => within(b.page)),
    links: score.links.filter((l) => within(l.from.page) && within(l.to.page)).map((l) => ({ ...l, from: moved(l.from), to: moved(l.to) })),
    // Pictures, text and sizes kept of the old pages are out of date.
    rev: (score.rev ?? 0) + 1,
  };
  if (score.places) next.places = score.places.filter((p) => within(p.page)).map(moved);
  if (score.flags) next.flags = score.flags.filter((f) => within(f.page)).map(moved);
  if (score.cutPages) next.cutPages = score.cutPages.filter(within);
  if (score.pageCrops) next.pageCrops = Object.fromEntries(Object.entries(score.pageCrops).filter(([page]) => within(Number(page))));

  return {
    score: next,
    records: records
      .filter((r) => within(r.page))
      .map((r) => {
        const s = stretchOf(r.page);
        return s ? { page: r.page, items: r.items.map((item) => (sound(item) ? stretchItem(item, s.sx, s.sy) : item)) } : r;
      }),
  };
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const pagesOf = (n: number) => count(n, 'page', 'pages');

/** "page 3", "pages 3 and 4", "pages 3, 4 and 7", or just how many when the list would be long. */
function named(pages: number[]) {
  if (pages.length === 1) return `page ${pages[0]}`;
  if (pages.length > 4) return `${pages.length} pages`;
  return `pages ${pages.slice(0, -1).join(', ')} and ${pages[pages.length - 1]}`;
}

/** What a PDF with fewer pages would cost: the pages past its end with something marked on them, and what leads there. */
export function lostPast({ score, records }: StoredScore, pageCount: number) {
  const past = (page: number) => page > pageCount;
  const marked = [...records.filter((r) => r.items.length).map((r) => r.page), ...(score.flags ?? []).map((f) => f.page), ...(score.places ?? []).map((p) => p.page)];
  return {
    pages: [...new Set(marked.filter(past))].sort((a, b) => a - b),
    bookmarks: score.bookmarks.filter((b) => past(b.page)).length,
    links: score.links.filter((l) => past(l.from.page) || past(l.to.page)).length,
  };
}

/** What to ask before a PDF with another number of pages takes a score's place. Null when it has as many: then there is nothing to ask. */
export function questionFor(stored: StoredScore, pageCount: number): string | null {
  const had = stored.score.pageCount;
  if (pageCount === had) return null;
  let text = `The new PDF has ${pagesOf(pageCount)} and this score has ${had}. Markings stay on the same page numbers.`;
  if (afterReplace(orderOf(stored.score), had, pageCount).lost) text += ' The play order will not fit any more, so the pages will be played in the order of the PDF.';
  if (pageCount > had) return text;
  const lost = lostPast(stored, pageCount);
  const leading = [lost.bookmarks && count(lost.bookmarks, 'bookmark', 'bookmarks'), lost.links && count(lost.links, 'jump link', 'jump links')].filter(Boolean).join(' and ');
  if (lost.pages.length) text += ` Markings on ${named(lost.pages)} will be removed.`;
  if (leading) text += ` ${leading} that ${lost.bookmarks + lost.links === 1 ? 'leads' : 'lead'} past page ${pageCount} will be removed${lost.pages.length ? ' too' : ''}.`;
  if (!lost.pages.length && !leading) text += ` Nothing is marked after page ${pageCount}.`;
  return text;
}

/** The score has been changed since it was looked at, so what was worked out for it no longer fits. */
export class ScoreChanged extends Error {}

/** A PDF put in a score's place: what was stored before, the old file with it, and what is stored since. */
export type Swap = NonNullable<Awaited<ReturnType<typeof db.replaceFile>>>;

/**
 * Store `file` in place of a score's PDF, and fit what is stored of the score to it, in one go.
 * `rev` is the revision the page sizes in `was` were read from: if the pages have been edited since, in
 * another window say, nothing is changed. Null when the score has been deleted.
 */
export function swapPdf(scoreId: string, file: ArrayBuffer, rev: number, was: Size[], now: Size[]): Promise<Swap | null> {
  return db.replaceFile(scoreId, file, (stored) => {
    if ((stored.score.rev ?? 0) !== rev) throw new ScoreChanged();
    return fitToPages(stored, was, now, file.byteLength);
  });
}

/**
 * Take a replacement back: the old file, and everything the replacement changed as it was before.
 * Like any other change it is put onto what is stored now (see merge.ts), so a marking made since stays.
 */
export function undone(swap: Swap, stored: StoredScore): StoredScore {
  const score = applyChanges(stored.score, [{ before: swap.after.score, after: swap.before.score }]) as Score;
  const pages = (records: StoredScore['records']) => new Map(records.map((r) => [r.page, r.items]));
  const [now, from, to] = [stored.records, swap.after.records, swap.before.records].map(pages);
  const records = [...new Set([...now.keys(), ...to.keys()])].map((page) => ({ page, items: rebase(now.get(page) ?? [], from.get(page) ?? [], to.get(page) ?? []) }));
  // Not the old revision: that one's pictures may still be kept by a window that has not heard yet.
  return { score: { ...score, rev: (stored.score.rev ?? 0) + 1 }, records };
}

/** Put the old PDF (`file`) back, unless the pages have been edited or replaced again since. Null when the score has been deleted. */
export function swapBack(scoreId: string, swap: Swap, file: ArrayBuffer): Promise<Swap | null> {
  return db.replaceFile(scoreId, file, (stored) => {
    if ((stored.score.rev ?? 0) !== (swap.after.score.rev ?? 0)) throw new ScoreChanged();
    return undone(swap, stored);
  });
}
