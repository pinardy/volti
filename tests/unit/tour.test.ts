import { expect, it } from 'vitest';
import { partsFor, passes, type Seen, type TourStep } from '../../src/tourSteps';

const at: Seen = { page: 1, made: 2, undone: 0, carried: 0, flags: 1, landed: null, landedAt: 0 };
const then = (change: Partial<Seen>): Seen => ({ ...at, ...change });

it.each<[TourStep, Partial<Seen>, boolean]>([
  ['turn', { page: 2 }, true],
  // Half a page is a turn too, for those who turn that way.
  ['turn', { page: 1.5 }, true],
  ['turn', { made: 3 }, false],
  ['mark', { made: 3 }, true],
  ['mark', { page: 2 }, false],
  ['undo', { made: 1, undone: 1 }, true],
  ['undo', { made: 3 }, false],
  ['goto', { landed: 'A', landedAt: 5 }, true],
  ['goto', { landed: 'C', landedAt: 5, page: 2 }, false],
  ['goto', { page: 2 }, false],
  ['carry', { carried: 1, made: 3 }, true],
  // Any other marking is not what was asked for.
  ['carry', { made: 3 }, false],
  ['see', { page: 2 }, true],
  ['see', { page: 0.5 }, false],
  ['flag', { flags: 2 }, true],
  ['flag', { flags: 0 }, false],
  ['done', { flags: 2, page: 3 }, false],
])('%s: %o passes %s', (step, change, passed) => {
  expect(passes(step, at, then(change))).toBe(passed);
});

it('going to the same letter again counts, as it is asked for again', () => {
  expect(passes('goto', then({ landed: 'A', landedAt: 5 }), then({ landed: 'A', landedAt: 9 }))).toBe(true);
  expect(passes('goto', then({ landed: 'A', landedAt: 5 }), then({ landed: 'A', landedAt: 5, page: 2 }))).toBe(false);
});

it('leaves out bringing bars forward where pages are not turned', () => {
  expect(partsFor(false).map((part) => part[0])).toEqual(['turn', 'mark', 'goto', 'carry', 'flag']);
  expect(partsFor(true).map((part) => part[0])).toEqual(['turn', 'mark', 'goto', 'flag']);
});
