import type { Position, Score } from './types';

export const pageKey = (scoreId: string, page: number) => `${scoreId}:${page}`;

/** The next page that is played after (or before) this one, passing over pages that are cut. Null when there is none. */
export function pageBeside(page: number, dir: 1 | -1, count: number, cut: readonly number[] = []): number | null {
  for (let p = page + dir; p >= 1 && p <= count; p += dir) if (!cut.includes(p)) return p;
  return null;
}

/**
 * Where a page turn lands within a score, or null at its first or last page (where the turn
 * carries on into the next tab instead). The viewer uses this too, to draw those pages ahead of the turn.
 * Pages that are cut are passed over. Of two pages side by side, both have to be.
 * A page whose last bars are carried over (`carried`) turns in one go, never by half: the next page shows those bars itself.
 */
export function turned(pos: Position, dir: 1 | -1, count: number, spread: boolean, halfTurns: boolean, cut: readonly number[] = [], carried: (page: number) => boolean = () => false): Position | null {
  const at = (page: number | null, half = false) => (page === null ? null : { page, half });
  if (spread) {
    const left = pos.page - ((pos.page - 1) % 2);
    const beside = pageBeside(dir === 1 ? left + 1 : left, dir, count, cut);
    return beside === null ? null : at(beside - ((beside - 1) % 2));
  }
  const next = pageBeside(pos.page, dir, count, cut);
  if (halfTurns) {
    if (dir === 1) return pos.half || next === null || carried(pos.page) ? at(next) : at(pos.page, true);
    return pos.half ? at(pos.page) : at(next, next === null || !carried(next));
  }
  return at(next);
}

/** Where a score is entered: its first page that is played, or coming from behind its last. */
export const firstPlayed = (score: Score, dir: 1 | -1) => (dir === 1 ? pageBeside(0, 1, score.pageCount, score.cutPages) : pageBeside(score.pageCount + 1, -1, score.pageCount, score.cutPages)) ?? 1;
