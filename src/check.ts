import { PAPER_WHITE } from './tools';
import type { Bookmark, Crop, Flag, Item, JumpLink, Layer, PagePoint, Place, Score, Setlist } from './types';
import { uid } from './types';

/**
 * Checks for data from outside the app: a markings file, a backup, a record in storage that went wrong.
 * They are strict only on what drawing needs. Extra fields are kept, optional ones that make no sense are
 * dropped, and a marking of a kind this version does not know is told apart from a damaged one.
 */

type Fields = Record<string, unknown>;

export const isFields = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** A place on a page, in points. The limit is far beyond any page; past it, drawing overflows. */
const isPoint = (v: unknown): v is number => isNumber(v) && Math.abs(v) <= 1e6;
const isLength = (v: unknown): v is number => isPoint(v) && v > 0;
const isPageOf = (v: unknown, pageCount: number): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= pageCount;

/** Without the named fields. */
function without(data: Fields, keys: string[]): Fields {
  return Object.fromEntries(Object.entries(data).filter(([key]) => !keys.includes(key)));
}

/** The good entries of a list, and how many were left out. A list that is not there is an empty one. */
export function checkList<T>(data: unknown, check: (entry: unknown) => T | null): { good: T[]; bad: number } {
  if (data === undefined || data === null) return { good: [], bad: 0 };
  if (!Array.isArray(data)) return { good: [], bad: 1 };
  const good = data.map(check).filter((x) => x !== null);
  return { good, bad: data.length - good.length };
}

/** What each kind of marking cannot be drawn without. */
const NEEDS: Record<Item['type'], (i: Fields) => boolean> = {
  stroke: (i) => isLength(i.width) && Array.isArray(i.points) && i.points.length >= 2 && i.points.length % 2 === 0 && i.points.every(isPoint),
  text: (i) => isText(i.text) && isLength(i.size),
  stamp: (i) => isText(i.kind) && isLength(i.size),
  note: (i) => isText(i.text) && isLength(i.size),
  // Only a picture held in the marking itself: a web address would be fetched whenever the page is shown.
  image: (i) => isLength(i.w) && isLength(i.h) && isText(i.src) && i.src.startsWith('data:image/'),
  cut: (i) => isLength(i.w) && isLength(i.h),
  carry: (i) => isLength(i.w) && isLength(i.h),
  tempo: (i) => isLength(i.bpm),
};
const COLOURED = ['stroke', 'text', 'stamp', 'tempo'];
/** The tools a stroke can have been made with. */
const STROKE_TOOLS = ['pen', 'highlighter', 'whiteout'];
/** The colour to give a stroke that came without one. */
const STROKE_COLOURS: Record<string, string> = { highlighter: '#ffd60a', whiteout: PAPER_WHITE };

function checkItem(data: unknown): Item | 'newer' | null {
  if (!isFields(data) || !isText(data.type) || !data.type) return null;
  if (!Object.hasOwn(NEEDS, data.type)) return 'newer';
  if (data.type === 'stroke') {
    if (isText(data.tool) && !STROKE_TOOLS.includes(data.tool)) return 'newer';
    if (!isText(data.tool)) return null;
  } else if (!isPoint(data.x) || !isPoint(data.y)) return null;
  if (!NEEDS[data.type as Item['type']](data)) return null;

  const drop: string[] = [];
  if (!isText(data.layer)) drop.push('layer');
  if (!isNumber(data.opacity) || data.opacity < 0 || data.opacity > 1) drop.push('opacity');
  // Without its pressure a stroke is still there, as a plain line.
  if (!Array.isArray(data.pressure) || !data.pressure.every(isPoint)) drop.push('pressure');
  // A tempo mark with a bar or a size that makes no sense is still there, with the metronome's bar and at the usual size.
  if (data.type === 'tempo' && !(Number.isInteger(data.beats) && isLength(data.beats))) drop.push('beats');
  if (data.type === 'tempo' && !isLength(data.scale)) drop.push('scale');
  const item = without(data, drop);
  if (!isText(item.id) || !item.id) item.id = uid();
  // Export can only read colours written like this, and every version has written them so.
  if (COLOURED.includes(data.type) && !(isText(item.color) && /^#[0-9a-f]{6}$/i.test(item.color))) item.color = STROKE_COLOURS[item.tool as string] ?? '#1f2023';
  return item as unknown as Item;
}

export interface Checked {
  /** Safe to draw. */
  items: Item[];
  /** Kinds this version does not know, as they came. They can be stored (nothing is drawn for them) but not moved or turned. */
  newer: Item[];
  /** How many were damaged. */
  bad: number;
}

export function checkItems(data: unknown): Checked {
  const result: Checked = { items: [], newer: [], bad: 0 };
  if (data === undefined || data === null) return result;
  if (!Array.isArray(data)) return { ...result, bad: 1 };
  for (const entry of data) {
    const item = checkItem(entry);
    if (item === 'newer') result.newer.push(entry as Item);
    else if (item) result.items.push(item);
    else result.bad++;
  }
  return result;
}

/** A page of markings. */
export function checkRecord(data: unknown, pageCount: number): (Checked & { page: number }) | null {
  if (!isFields(data) || !isPageOf(data.page, pageCount)) return null;
  return { page: data.page, ...checkItems(data.items) };
}

const isPagePoint = (v: unknown, pageCount: number): v is Fields & PagePoint => isFields(v) && isPageOf(v.page, pageCount) && isPoint(v.x) && isPoint(v.y);
const withId = (data: Fields) => (isText(data.id) && data.id ? data : { ...data, id: uid() });

export const checkBookmark = (pageCount: number) => (b: unknown) => (isFields(b) && isPageOf(b.page, pageCount) && isText(b.title) ? (withId(b) as unknown as Bookmark) : null);
export const checkLink = (pageCount: number) => (l: unknown) =>
  isFields(l) && isPagePoint(l.from, pageCount) && isPagePoint(l.to, pageCount) ? (withId({ ...l, label: isText(l.label) ? l.label : '' }) as unknown as JumpLink) : null;
export const checkPlace = (pageCount: number) => (p: unknown) => (isPagePoint(p, pageCount) && isText(p.label) && p.label ? (withId(p) as unknown as Place) : null);
export const checkPage = (pageCount: number) => (page: unknown) => (isPageOf(page, pageCount) ? page : null);
export const checkLayer = (l: unknown): Layer | null => (isFields(l) && isText(l.id) && l.id && isText(l.name) ? { ...l, id: l.id, name: l.name, visible: l.visible !== false } : null);
const checkText = (v: unknown) => (isText(v) && v ? v : null);

const checkFlag = (pageCount: number) => (f: unknown) => {
  if (!isPagePoint(f, pageCount)) return null;
  const drop = [...(isText(f.text) ? [] : ['text']), ...(isNumber(f.done) ? [] : ['done'])];
  return withId({ ...without(f, drop), at: isNumber(f.at) ? f.at : 0 }) as unknown as Flag;
};

const checkCrop = (c: unknown): Crop | null => {
  if (!isFields(c)) return null;
  const { top, right, bottom, left } = c;
  if (![top, right, bottom, left].every((n) => isNumber(n) && n >= 0 && n < 1)) return null;
  return (top as number) + (bottom as number) < 1 && (left as number) + (right as number) < 1 ? (c as unknown as Crop) : null;
};

/** A score's record, or null when there is no telling which score it is or how many pages it has. */
export function checkScore(data: unknown): Score | null {
  if (!isFields(data) || !isText(data.id) || !data.id || !isPageOf(data.pageCount, 1e5)) return null;
  const n = data.pageCount;
  const drop = (['tempo', 'beats', 'subdivision', 'markScale', 'scrollSpeed'] as const).filter((key) => !isLength(data[key])) as string[];
  if (!isNumber(data.openedAt)) drop.push('openedAt');
  if (!isNumber(data.rev)) drop.push('rev');
  if (!isText(data.composer)) drop.push('composer');
  if (!isText(data.activeLayer)) drop.push('activeLayer');
  const score: Fields = {
    ...without(data, drop),
    name: checkText(data.name) ?? 'Untitled',
    addedAt: isNumber(data.addedAt) ? data.addedAt : Date.now(),
    bytes: isNumber(data.bytes) ? data.bytes : 0,
    lastPage: isPageOf(data.lastPage, n) ? data.lastPage : 1,
    bookmarks: checkList(data.bookmarks, checkBookmark(n)).good,
    links: checkList(data.links, checkLink(n)).good,
  };
  // The rest stays out of the record when it was not in it.
  const optional: Record<string, () => unknown> = {
    tags: () => checkList(data.tags, checkText).good,
    places: () => checkList(data.places, checkPlace(n)).good,
    flags: () => checkList(data.flags, checkFlag(n)).good,
    cutPages: () => checkList(data.cutPages, checkPage(n)).good,
    playOrder: () => checkList(data.playOrder, checkPage(n)).good,
    layers: () => checkList(data.layers, checkLayer).good,
    crop: () => checkCrop(data.crop),
    pageCrops: () => (isFields(data.pageCrops) ? Object.fromEntries(Object.entries(data.pageCrops).filter(([page, crop]) => isPageOf(Number(page), n) && checkCrop(crop))) : {}),
  };
  for (const [key, check] of Object.entries(optional)) if (data[key] !== undefined) score[key] = check();
  return score as unknown as Score;
}

export function checkSetlist(data: unknown): Setlist | null {
  if (!isFields(data) || !isText(data.id) || !data.id) return null;
  return { ...data, id: data.id, name: checkText(data.name) ?? 'Setlist', scoreIds: checkList(data.scoreIds, checkText).good };
}

/** What to tell someone about markings that were not taken on, to add to a message. Empty when there is nothing to tell. */
export function leftOut(damaged: number, unknown: number): string {
  const count = (n: number) => `${n} ${n === 1 ? 'marking' : 'markings'}`;
  let text = '';
  if (damaged) text += ` ${count(damaged)} ${damaged === 1 ? 'was' : 'were'} damaged and left out.`;
  if (unknown) text += ` ${count(unknown)} of a kind this version does not know ${unknown === 1 ? 'was' : 'were'} left out.`;
  return text;
}
