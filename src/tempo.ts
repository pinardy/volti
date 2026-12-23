import { scaleTempo, type Item, type TempoItem } from './types';

/**
 * A tempo mark is put on the page where a tempo starts, and shows it as a quarter note and a number: ♩ = 96.
 * Tapped while reading, it starts the metronome at that tempo, and tapped again it stops it. The rules
 * are here; drawing is in components/TempoMark.tsx and the editor in components/TempoCard.tsx.
 */

/** The slowest and the fastest tempo the metronome plays, in beats a minute. */
export const TEMPO_MIN = 30;
export const TEMPO_MAX = 240;
/** The tempo a score starts with before it has one of its own. */
export const TEMPO_START = 80;

export const clampTempo = (bpm: number) => Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, Math.round(bpm)));

/** How many beats a bar can be given. */
export const BAR_BEATS = [1, 2, 3, 4, 5, 6, 7, 9, 12];

/** A pause this long between taps starts the count afresh, and no more than this many taps are counted. */
const TAP_PAUSE_MS = 2500;
const TAPS_COUNTED = 5;

/**
 * Tap tempo: the taps that count once this one (at `now`, in milliseconds) is added, and the tempo they give.
 * One tap gives none yet.
 */
export function tapTempo(taps: readonly number[], now: number): { taps: number[]; bpm: number | null } {
  const recent = [...taps.filter((t) => now - t < TAP_PAUSE_MS), now].slice(-TAPS_COUNTED);
  if (recent.length < 2) return { taps: recent, bpm: null };
  const interval = (recent[recent.length - 1] - recent[0]) / (recent.length - 1);
  return { taps: recent, bpm: clampTempo(60000 / interval) };
}

/** A new mark starts with the metronome's tempo for the score it is put on. Its bar is the metronome's until it is given one. */
export const startingTempo = (score: { tempo?: number } | undefined) => clampTempo(score?.tempo ?? TEMPO_START);

/** The mark in words, for a label and for finding it. */
export const tempoLabel = (bpm: number) => `♩ = ${bpm}`;

/** Height of the writing in a mark of the usual size, in points: that of a tempo printed over a staff, and large enough to tap. */
export const TEMPO_SIZE = 16;

/*
 * The mark is laid out here, in multiples of its size, so that the screen, the exported PDF and the box that
 * is tapped agree. The note is a shape: the font the PDF is written in has no quarter note. The widths of
 * "=", a space and a digit are those of Helvetica, which is what the PDF uses and what the screen asks for.
 */
const NOTE_WIDTH = 0.4;
const NOTE_GAP = 0.24;
const EQUALS_WIDTH = 0.584;
const SPACE_WIDTH = 0.278;
const DIGIT_WIDTH = 0.556;
/** The writing stands on a line this far under the middle of the mark. */
const BASELINE = 0.4;
/** Room around the writing, inside the box. */
const PAD_X = 0.42;
const HALF_HEIGHT = 0.7;

export interface TempoShape {
  /** Height of the writing, in points. */
  size: number;
  /** The whole mark: what is tapped, selected and erased, and what is filled while it plays. */
  box: { x0: number; y0: number; x1: number; y1: number };
  /** The note's head and its stem, as outlines to fill: x0, y0, x1, y1, ... */
  head: number[];
  stem: number[];
  /** "= 96", where it starts, how wide it is, and the line it stands on. */
  text: string;
  textX: number;
  textWidth: number;
  baseline: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Where everything in a mark goes. `x` and `y` are its middle. */
export function tempoShape({ x, y, bpm, scale }: Pick<TempoItem, 'x' | 'y' | 'bpm' | 'scale'>): TempoShape {
  const size = TEMPO_SIZE * (scale ?? 1);
  const text = `= ${bpm}`;
  const textWidth = (EQUALS_WIDTH + SPACE_WIDTH + String(bpm).length * DIGIT_WIDTH) * size;
  const width = (NOTE_WIDTH + NOTE_GAP) * size + textWidth;
  const left = x - width / 2;
  const baseline = y + BASELINE * size;
  // The head leans as an engraved one does, and the stem rises from its right side.
  const cx = left + 0.2 * size;
  const cy = baseline - 0.13 * size;
  const lean = (-20 * Math.PI) / 180;
  const head: number[] = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const [u, v] = [0.2 * size * Math.cos(a), 0.135 * size * Math.sin(a)];
    head.push(r2(cx + u * Math.cos(lean) - v * Math.sin(lean)), r2(cy + u * Math.sin(lean) + v * Math.cos(lean)));
  }
  const [s0, s1] = [left + 0.335 * size, left + 0.395 * size];
  const [top, foot] = [baseline - 0.92 * size, baseline - 0.17 * size];
  const stem = [s0, foot, s0, top, s1, top, s1, foot].map(r2);
  return {
    size,
    box: { x0: left - PAD_X * size, y0: y - HALF_HEIGHT * size, x1: left + width + PAD_X * size, y1: y + HALF_HEIGHT * size },
    head,
    stem,
    text,
    textX: r2(left + (NOTE_WIDTH + NOTE_GAP) * size),
    textWidth: r2(textWidth),
    baseline: r2(baseline),
  };
}

/** The tempo mark the metronome is playing from, and what it plays. */
export interface PlayingTempo {
  scoreId: string;
  page: number;
  id: string;
  bpm: number;
  /** Beats in a bar, when the mark has its own. */
  beats?: number;
}

/** What the metronome plays from a mark: a tempo it can play, and a bar it can count. */
export function playingFrom(scoreId: string, page: number, mark: Pick<TempoItem, 'id' | 'bpm' | 'beats'>): PlayingTempo {
  const longest = BAR_BEATS[BAR_BEATS.length - 1];
  return { scoreId, page, id: mark.id, bpm: clampTempo(mark.bpm), ...(mark.beats ? { beats: Math.min(longest, mark.beats) } : {}) };
}

/**
 * The playing mark after its page's markings changed. Erased, undone or deleted, it plays no longer (null).
 * Set to another tempo or bar, it plays that from the next beat. Otherwise it is given back as it was.
 */
export function followMark(playing: PlayingTempo, items: readonly Item[]): PlayingTempo | null {
  const item = items.find((i) => i.id === playing.id);
  if (!item || item.type !== 'tempo') return null;
  const now = playingFrom(playing.scoreId, playing.page, item);
  return now.bpm === playing.bpm && now.beats === playing.beats ? playing : now;
}

/** What a tempo mark is while its card is open. Without an id it is a new one, not on the page yet. */
export interface TempoDraft {
  id: string | null;
  x: number;
  y: number;
  bpm: number;
  beats?: number;
}

/** What a new mark goes by until it is put on the page. */
export const DRAFT_ID = 'tempo-draft';

/** A tempo mark with the tempo and the bar it has been given. No bar of its own: the metronome's. */
export function withTempo<T extends TempoItem>(item: T, bpm: number, beats?: number): T {
  const { beats: _, ...rest } = item;
  return { ...rest, bpm, ...(beats ? { beats } : {}) } as T;
}

/**
 * A page's markings as they show while a tempo mark is being set: that mark as its card has it now, and a new one
 * where it will be, in the colour in hand and at the score's marking size.
 */
export function withDraft(items: Item[], draft: TempoDraft, color: string, markScale: number): Item[] {
  if (draft.id) return items.map((i) => (i.id === draft.id && i.type === 'tempo' ? withTempo(i, draft.bpm, draft.beats) : i));
  return [...items, scaleTempo({ id: DRAFT_ID, type: 'tempo', x: draft.x, y: draft.y, bpm: draft.bpm, color }, markScale)];
}
