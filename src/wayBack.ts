import type { Position } from './types';

/**
 * After a jump (to a bar, a search result, a bookmark, the far end of the slider) the way back to
 * where the reader was is on offer for a while: "look at bar 50… right, back to where we were".
 * What it is, and when it is over, is worked out here. The store keeps it (store/reading.ts) and
 * the button that shows it is components/WayBack.tsx.
 */
export interface WayBack {
  scoreId: string;
  /** The score's pages as they were then. Once they are edited, the old page numbers lead somewhere else. */
  rev: number;
  /** Where the reader was. Jumping on from where a jump landed does not change it. */
  from: Position;
  /** Where the last jump landed. */
  landed: Position;
}

/** The reader has moved on once this many page turns lie between the page on screen and where the jump landed. */
const MOVED_ON = 2;

/** The first of the pages on screen: of two side by side, the left one. */
const first = (page: number, spread: boolean) => (spread ? page - ((page - 1) % 2) : page);

/** Tells whether a place is on screen at another: the same page or, of two pages side by side, the same pair. */
export const inView = (place: Position, at: Position, spread: boolean) => first(place.page, spread) === first(at.page, spread);

/** How many page turns lie between two places. Two pages side by side turn together. */
export const turnsBetween = (a: Position, b: Position, spread: boolean) => Math.abs(first(a.page, spread) - first(b.page, spread)) / (spread ? 2 : 1);

/**
 * The way back after a jump from `was` to `landed`. A jump made while one is on offer keeps where
 * that one leads, so it always goes back to where the reader really was. There is none when that
 * place is still on screen.
 */
export function afterJump(before: WayBack | null, scoreId: string, rev: number, was: Position, landed: Position, spread: boolean): WayBack | null {
  const from = before && before.scoreId === scoreId && before.rev === rev ? before.from : was;
  return inView(from, landed, spread) ? null : { scoreId, rev, from, landed };
}

/** What the way back is judged against: the score on screen and where it is at. */
export interface Reading {
  activeId: string | null;
  /** Of the score on screen. */
  rev: number;
  position: Position;
  spread: boolean;
  locked: boolean;
}

/**
 * Tells whether the way back is over: another score is on screen (or none), its pages were edited,
 * the screen is locked for a performance, the reader has come back without it, or has played on
 * from where the jump landed.
 */
export function isOver(way: WayBack, now: Reading): boolean {
  if (now.activeId !== way.scoreId || now.rev !== way.rev || now.locked) return true;
  return inView(way.from, now.position, now.spread) || turnsBetween(way.landed, now.position, now.spread) >= MOVED_ON;
}
