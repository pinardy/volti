import { moveItem, scaleItem, unionBounds, type Box } from './geometry';
import { MEDIUM, STAMP_SIZES } from './tools';
import type { CustomStamp, Item, StrokeItem } from './types';

/**
 * Stamps of your own: something you drew, kept to put down again with one tap.
 *
 * A stamp holds copies of the markings it was made from, around the middle of their box, at the size
 * they would have with the medium stamp size on a score whose marking size is 100%. Putting one down
 * makes ordinary markings again, so nothing else in the app needs to know where they came from.
 */

/** How many stamps of your own are kept. */
export const MAX_OWN_STAMPS = 24;
/** How many markings one stamp can hold. */
export const MAX_STAMP_MARKINGS = 30;
/** How many points all the lines of one stamp can have together. */
export const MAX_STAMP_POINTS = 2000;
/** How many letters all the text in one stamp can have together. */
export const MAX_STAMP_LETTERS = 80;
/** How wide or tall the drawing can be on the page, in points: about half the width of a page. */
export const MAX_STAMP_SPAN = 300;

/** The stamp tray and the pen know a stamp of your own by this, where a built-in one has its kind. */
export const ownKind = (id: string) => `custom:${id}`;
export const isOwnKind = (kind: string) => kind.startsWith('custom:');
/** The stamp a kind stands for, if it is one of yours and still there. */
export const ownStamp = (stamps: CustomStamp[], kind: string) => (isOwnKind(kind) ? stamps.find((s) => ownKind(s.id) === kind) : undefined);

/** How much bigger than drawn a stamp of your own goes down with this stamp size (0 to 4), before the score's marking size. */
export const ownStampScale = (size: number) => (STAMP_SIZES[size] ?? STAMP_SIZES[MEDIUM]) / STAMP_SIZES[MEDIUM];

/** What a stamp can hold: pen and highlighter lines, shapes, text and built-in stamps. */
export const canBeStamped = (item: Item) => (item.type === 'stroke' ? item.tool === 'pen' || item.tool === 'highlighter' : item.type === 'text' || item.type === 'stamp');

/** Why a selection was not made into a stamp: nothing in it can be one, it is too big, or there is too much in it. */
export type Refusal = 'nothing' | 'big' | 'much';

export const REFUSALS: Record<Refusal, string> = {
  nothing: 'Nothing selected can be a stamp. A stamp holds lines, shapes, text and stamps.',
  big: 'That is too big for a stamp. Select something smaller, up to about half a page wide.',
  much: 'That is too much for one stamp. Select fewer markings, or draw it with fewer lines.',
};

export const FULL = `You have ${MAX_OWN_STAMPS} stamps of your own, and that is as many as Volti keeps. Remove one you no longer use, then save this one.`;

const round = (n: number, to = 100) => Math.round(n * to) / to;

/** Coordinates to a hundredth of a point, as markings are saved. */
function tidy(item: Item): Item {
  if (item.type === 'stroke') return { ...item, width: round(item.width, 1000), points: item.points.map((n) => round(n)) };
  if (item.type === 'text' || item.type === 'stamp') return { ...item, x: round(item.x), y: round(item.y), size: round(item.size, 1000) };
  return item;
}

const LEFT_OUT: [(item: Item) => boolean, string][] = [
  [(i) => i.type === 'note', 'notes'],
  [(i) => i.type === 'cut', 'cuts'],
  [(i) => i.type === 'carry', 'bars brought forward'],
  [(i) => i.type === 'stroke' && i.tool === 'whiteout', 'white-out'],
  [(i) => i.type === 'image', 'pasted pictures'],
  [(i) => i.type === 'tempo', 'tempo marks'],
];

/** The kinds of marking among these that a stamp cannot hold, in words: "notes and white-out". Empty when there are none. */
export function leftOutNames(items: Item[]): string {
  const names = LEFT_OUT.filter(([is]) => items.some((i) => !canBeStamped(i) && is(i))).map(([, name]) => name);
  if (items.some((i) => !canBeStamped(i) && !LEFT_OUT.some(([is]) => is(i)))) names.push('other markings');
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '');
}

/** What to say once a stamp is saved, with what had to be left out of it. */
export function savedText(selected: Item[]): string {
  const left = leftOutNames(selected);
  return left ? `Saved to your stamps, without the ${left}: a stamp cannot hold those.` : 'Saved to your stamps.';
}

export type Made = { items: Item[] } | { refused: Refusal };

/**
 * The markings of a stamp, made from what is selected as it shows on the page. `k` is how much bigger than
 * its saved size a stamp goes down right now (the stamp size in hand and the score's marking size), so that
 * putting it down straight away gives what was drawn. What a stamp cannot hold is left out.
 */
export function makeStamp(selected: Item[], k: number, newId: () => string): Made {
  const kept = selected.filter(canBeStamped);
  const box = unionBounds(kept);
  if (!box) return { refused: 'nothing' };
  if (Math.max(box.x1 - box.x0, box.y1 - box.y0) > MAX_STAMP_SPAN) return { refused: 'big' };
  const points = kept.reduce((sum, i) => sum + (i.type === 'stroke' ? i.points.length / 2 : 0), 0);
  const letters = kept.reduce((sum, i) => sum + (i.type === 'text' ? i.text.length : 0), 0);
  if (kept.length > MAX_STAMP_MARKINGS || points > MAX_STAMP_POINTS || letters > MAX_STAMP_LETTERS) return { refused: 'much' };
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  const scale = k > 0 ? 1 / k : 1;
  return {
    items: kept.map((item) => {
      // Not tied to a layer: it goes down on whichever is being drawn on.
      const { layer: _, ...copy } = scaleItem(moveItem(item, -cx, -cy), scale, 0, 0);
      return tidy({ ...copy, id: newId() } as Item);
    }),
  };
}

/**
 * Copies of a stamp's markings to put on a page, with the middle of the stamp at (x, y) and `k` times its saved size.
 * All of them: a stamp saved by an earlier version may hold a pasted picture, and still goes down whole.
 */
export function placeStamp(stamp: CustomStamp, x: number, y: number, k: number, newId: () => string): Item[] {
  return stamp.items.map((item) => ({ ...tidy(moveItem(scaleItem(item, k, 0, 0), x, y)), id: newId() }));
}

/** A name for a new stamp, for its tooltip and for screen readers: what it says if it has words, or else a number. */
export function stampName(items: Item[], taken: string[]): string {
  const words = items.flatMap((i) => (i.type === 'text' ? [i.text.trim().split('\n')[0].trim()] : [])).find(Boolean);
  const base = words ? (words.length > 20 ? `${words.slice(0, 20).trim()}…` : words) : 'Your stamp';
  if (words && !taken.includes(base)) return base;
  for (let n = words ? 2 : 1; ; n++) if (!taken.includes(`${base} ${n}`)) return `${base} ${n}`;
}

/** The stamp in hand and the recent ones, without stamps of your own that are no longer there. Gives back null when all are. */
export function withoutLostStamps(stamps: CustomStamp[], stampKind: string, recent: string[], fallback: string): { stampKind: string; recentStamps: string[] } | null {
  const there = (kind: string) => !isOwnKind(kind) || !!ownStamp(stamps, kind);
  if (there(stampKind) && recent.every(there)) return null;
  const recentStamps = recent.filter(there);
  return { stampKind: there(stampKind) ? stampKind : (recentStamps[0] ?? fallback), recentStamps };
}

/** The colour of the stamp buttons in the tray, which previews are drawn on. */
const TRAY_PAPER = '#faf8f2';

/** How bright a colour written as #rgb or #rrggbb is, from 0 (black) to 1 (white). Null for anything else. */
function luminance(color: string): number | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) return null;
  const full = hex.length === 3 ? hex.replace(/./g, '$&$&') : hex;
  const [r, g, b] = [0, 2, 4].map((at) => {
    const c = parseInt(full.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Whether something in this colour would be hard to see on a stamp button: white, yellow, a pale colour of your own. */
export function isFaint(color: string): boolean {
  const l = luminance(color);
  return l !== null && (luminance(TRAY_PAPER)! + 0.05) / (l + 0.05) < 2;
}

const colourOf = (item: Item) => (item.type === 'stroke' || item.type === 'text' || item.type === 'stamp' ? item.color : '');
const isHighlighter = (item: Item): item is StrokeItem => item.type === 'stroke' && item.tool === 'highlighter';

export interface StampPreview {
  /** What to show of the drawing's own space, with room around it. */
  box: Box;
  /** How many of the stamp's points one pixel of the preview is. */
  perPx: number;
  /** What is too pale to see on the button, to be drawn with a dark edge. It lies under the rest. */
  faint: Item[];
  /** What shows well as it is. */
  plain: Item[];
}

/**
 * A stamp as its button shows it, `w` by `h` pixels. Lines that would come out thinner than a pixel are
 * drawn that wide (and without their pressure, which could not be seen anyway), so that a large, finely
 * drawn stamp still shows. Highlighting lies under the rest, as it does on a page.
 */
export function stampPreview(stamp: CustomStamp, w: number, h: number): StampPreview {
  const { items } = stamp;
  const b = unionBounds(items) ?? { x0: -10, y0: -10, x1: 10, y1: 10 };
  // Two pixels are kept free on each side, for the widened lines and the dark edges.
  const perPx = Math.max((b.x1 - b.x0) / (w - 4), (b.y1 - b.y0) / (h - 4), 0.05);
  const thinnest = 1.2 * perPx;
  const shown = items.map((item): Item => {
    if (item.type !== 'stroke' || item.width >= thinnest) return item;
    const { pressure: _, ...line } = item;
    return { ...line, width: thinnest };
  });
  const ordered = [...shown.filter(isHighlighter), ...shown.filter((i) => !isHighlighter(i))];
  const pad = 2 * perPx;
  return {
    box: { x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad },
    perPx,
    faint: ordered.filter((i) => isFaint(colourOf(i))),
    plain: ordered.filter((i) => !isFaint(colourOf(i))),
  };
}
