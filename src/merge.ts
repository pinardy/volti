/**
 * Putting changes together. What is saved is never a whole page or a whole score as this window
 * happens to know it, but what this window changed, put onto what is stored at that moment. So marks
 * made in another window, or stored before this window had read them, are kept.
 */

/** Something that went from `before` to `after`. Null stands for not being there. */
export interface Change {
  before: unknown;
  after: unknown;
}

type Listed = { id: string };
type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const isListed = (value: unknown): value is Listed => isFields(value) && typeof value.id === 'string';

/** The same data, whichever copy of it. A field that is undefined counts as absent. */
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!isFields(a) || !isFields(b)) return false;
  return Object.keys({ ...a, ...b }).every((key) => same(a[key], b[key]));
}

/** What says how big a marking is, how far apart two of them may be and still be the same, and what it is when it is not there. */
const SIZES: [key: string, slack: number, absent?: number][] = [
  ['size', 0.01],
  // A tempo mark's size, as a multiple of the usual one.
  ['scale', 0.003, 1],
];

/** The same marking. Stamps, text and tempo marks on a score with its own marking size come back from the screen rounded, which is no change. */
function alike(a: unknown, b: unknown): boolean {
  if (same(a, b)) return true;
  if (!isFields(a) || !isFields(b)) return false;
  return SIZES.some(([key, slack, absent]) => {
    const [p, q] = [a[key] ?? absent, b[key] ?? absent];
    return typeof p === 'number' && typeof q === 'number' && Math.abs(p - q) < slack && same({ ...a, [key]: 0 }, { ...b, [key]: 0 });
  });
}

/**
 * What was done between `from` and `to`, done to `now`: things added, changed and removed, told apart by id.
 * Everything else in `now` stays, and so does anything already removed there. Gives back `now` itself when there is nothing to do.
 *
 * With `careful`, for undo, only things that are still as `from` has them are touched.
 */
export function rebase<T extends Listed>(now: T[], from: T[], to: T[], careful = false): T[] {
  if (from === to) return now;
  const was = new Map(from.map((x) => [x.id, x]));
  const wanted = new Map(to.map((x) => [x.id, x]));
  const here = new Set(now.map((x) => x.id));
  const next: T[] = [];
  let changed = false;
  for (const item of now) {
    const a = was.get(item.id);
    const b = wanted.get(item.id);
    const ours = a ? !(b && alike(a, b)) && !(careful && !alike(item, a)) : !!b && !careful && !same(item, b);
    if (!ours) next.push(item);
    else {
      changed = true;
      if (b) next.push(b);
    }
  }
  // Additions go in front of whatever they were in front of, or else on top of everything.
  let left = to.filter((x) => !was.has(x.id) && !here.has(x.id)).length;
  changed ||= left > 0;
  for (let i = to.length - 1, at = next.length; i >= 0 && left; i--) {
    const { id } = to[i];
    if (!was.has(id) && !here.has(id)) {
      next.splice(at, 0, to[i]);
      left--;
    } else {
      const found = next.findIndex((x) => x.id === id);
      if (found >= 0) at = found;
    }
  }
  return changed ? next : now;
}

/** Lists of plain values: cut pages and folder names, each there once, or a setlist's scores (`repeats`), in the order of `to`. */
function mergeValues(now: unknown[], from: unknown[], to: unknown[], repeats: boolean): unknown[] {
  const without = (list: unknown[], taken: unknown[]) => {
    const left = [...taken];
    return list.filter((value) => {
      const i = left.indexOf(value);
      if (i >= 0) left.splice(i, 1);
      return i < 0;
    });
  };
  const next = [...without(to, without(from, now)), ...without(now, from)];
  const once = repeats ? next : [...new Set(next)];
  return once.every((value) => typeof value === 'number') ? once.sort((a, b) => a - b) : once;
}

function merge(now: unknown, from: unknown, to: unknown, field = ''): unknown {
  if (same(from, to)) return now;
  if (same(now, from)) return to;
  // A play order has the same page more than once, in an order that matters: it is one thing, and the last one set stands.
  if (field === 'playOrder') return to;
  if (Array.isArray(to)) {
    const [mine, base] = [now, from].map((list) => (Array.isArray(list) ? (list as unknown[]) : []));
    if ([...mine, ...base, ...(to as unknown[])].every(isListed)) return rebase(mine as Listed[], base as Listed[], to as Listed[]);
    return mergeValues(mine, base, to, field === 'scoreIds');
  }
  // A page's margins belong together; the pages that have their own do not.
  if (isFields(to) && (!field || field === 'pageCrops')) {
    const [mine, base] = [now, from].map((value) => (isFields(value) ? value : {}));
    const next = { ...mine };
    for (const key of Object.keys({ ...base, ...to })) {
      const value = merge(mine[key], base[key], to[key], key);
      if (value === undefined) delete next[key];
      else next[key] = value;
    }
    return next;
  }
  return to;
}

/** Changes made one after the other, put onto what is stored. What is no longer there is not brought back by a change to it. */
export function applyChanges(stored: unknown, changes: readonly Change[]): unknown {
  let now: unknown = stored ?? null;
  for (const { before, after } of changes) {
    if (after === null || before === null) now = after;
    else if (now !== null) now = merge(now, before, after);
  }
  return now;
}

/** `next`, with every part that has not changed taken from `old`, so that only what is new is drawn again. */
export function reuse<T>(old: T, next: T): T {
  if (same(old, next)) return old;
  if (Array.isArray(old) && Array.isArray(next)) {
    const known = new Map(old.filter(isListed).map((x) => [x.id, x]));
    return next.map((x: unknown) => {
      const had = isListed(x) ? known.get(x.id) : undefined;
      return had && same(had, x) ? had : x;
    }) as T;
  }
  if (isFields(old) && isFields(next)) return Object.fromEntries(Object.entries(next).map(([key, value]) => [key, same(old[key], value) ? old[key] : value])) as T;
  return next;
}
