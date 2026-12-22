/**
 * A tour of what sets Volti apart, taken on the sample score: a few things to do, each noticed when it is done.
 * Nothing is done for the person but tidying up between steps, so that the next one starts from a known place.
 */
export type TourStep = 'turn' | 'mark' | 'undo' | 'goto' | 'carry' | 'see' | 'flag' | 'done';

/** The things to do, some in two halves. Bars are not brought forward in the scrolling layout, which has no page turns. */
const PARTS: TourStep[][] = [['turn'], ['mark', 'undo'], ['goto'], ['carry', 'see'], ['flag', 'done']];
export const partsFor = (scrolling: boolean) => PARTS.filter((part) => !(scrolling && part[0] === 'carry'));

/** The letter to go to: on the page whose last line runs into the turn. */
export const TOUR_LETTER = 'A';

/** What of the app a step looks at, of the sample score only. */
export interface Seen {
  /** Half a page further counts as half. */
  page: number;
  /** Markings made, and markings taken back. */
  made: number;
  undone: number;
  /** Boxes that bring bars forward. */
  carried: number;
  flags: number;
  /** The place last gone to, by its name. */
  landed: string | null;
  landedAt: number;
}

/** Whether what the step asks for has just been done. */
export function passes(step: TourStep, was: Seen, now: Seen): boolean {
  switch (step) {
    case 'turn':
      return now.page !== was.page;
    case 'mark':
      return now.made > was.made;
    case 'undo':
      return now.undone > was.undone;
    case 'goto':
      return now.landed === TOUR_LETTER && now.landedAt !== was.landedAt;
    case 'carry':
      return now.carried > was.carried;
    case 'see':
      return now.page > was.page;
    case 'flag':
      return now.flags > was.flags;
    default:
      return false;
  }
}
