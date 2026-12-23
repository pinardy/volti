import * as db from './db';
import { bounds } from './geometry';
import { loadDoc, onDocClosed, type PdfDoc } from './pdf';
import { tempoLabel } from './tempo';
import { layerOf, layersOf, scaleMarks, type Score } from './types';

/** A place where the words were found, with a little of the text around them. */
export interface Hit {
  page: number;
  /** Printed in the score, or written on it. */
  from: 'print' | 'text' | 'note' | 'tempo';
  before: string;
  match: string;
  after: string;
  /** Where it is on the page, in page points. */
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PrintedText {
  text: string;
  /** Which run of text each character belongs to (-1 for a space added between lines), and its place in it. */
  runOf: number[];
  charOf: number[];
  runs: { chars: number; x: number; y: number; dx: number; dy: number; size: number }[];
}

/** The text of each page read so far, kept while the score is open so that searching again is instant. */
const read = new Map<string, Map<number, PrintedText>>();
onDocClosed((scoreId) => read.delete(scoreId));

async function printedText(scoreId: string, doc: PdfDoc, pageNumber: number): Promise<PrintedText> {
  const known = read.get(scoreId)?.get(pageNumber);
  if (known) return known;
  const page = await doc.getPage(pageNumber);
  const [a, b, c, d, e, f] = page.getViewport({ scale: 1 }).transform;
  const out: PrintedText = { text: '', runOf: [], charOf: [], runs: [] };
  for (const item of (await page.getTextContent()).items) {
    if (!('str' in item)) continue;
    // The run's direction and size on the page as displayed.
    const [ta, tb, tc, td, te, tf] = item.transform as number[];
    const along = Math.hypot(ta, tb) || 1;
    const [ux, uy] = [ta / along, tb / along];
    out.runs.push({ chars: item.str.length, x: a * te + c * tf + e, y: b * te + d * tf + f, dx: (a * ux + c * uy) * item.width, dy: (b * ux + d * uy) * item.width, size: Math.hypot(tc, td) });
    for (let i = 0; i < item.str.length; i++) {
      out.runOf.push(out.runs.length - 1);
      out.charOf.push(i);
    }
    out.text += item.str;
    if (item.hasEOL) {
      out.text += ' ';
      out.runOf.push(-1);
      out.charOf.push(0);
    }
  }
  if (!read.has(scoreId)) read.set(scoreId, new Map());
  read.get(scoreId)!.set(pageNumber, out);
  return out;
}

/** Letters as they are compared: no capitals or accents, so "Fur Elise" finds "Für Elise". `at` gives each one's place in the original. */
function folded(text: string) {
  let plain = '';
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const letters = text[i].normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s/g, ' ').replace(/[\u2018\u2019]/g, "'");
    plain += letters;
    for (let k = 0; k < letters.length; k++) at.push(i);
  }
  at.push(text.length);
  return { plain, at };
}

/** Every place the words occur, as [start, end) in the text. */
function places(text: string, words: string): [number, number][] {
  const { plain, at } = folded(text);
  const found: [number, number][] = [];
  for (let i = plain.indexOf(words); i >= 0; i = plain.indexOf(words, i + words.length)) found.push([at[i], at[i + words.length - 1] + 1]);
  return found;
}

const AROUND = 32;
const snippet = (text: string, from: number, to: number) => ({
  before: `${from > AROUND ? '…' : ''}${text.slice(Math.max(0, from - AROUND), from).trimStart()}`,
  match: text.slice(from, to),
  after: `${text.slice(to, to + AROUND).trimEnd()}${to + AROUND < text.length ? '…' : ''}`,
});

export const MAX_HITS = 300;

/**
 * Look for words in the printed text of a score and in the text and notes written on it, page by page.
 * `onPage` gets what each page holds as it is read; return false from it to stop.
 * Tells whether the PDF has any text at all: a scan has none.
 */
export async function searchScore(score: Score, query: string, onPage: (hits: Hit[]) => boolean): Promise<{ hasText: boolean }> {
  const words = folded(query.trim()).plain;
  let hasText = false;
  if (!words) return { hasText };
  const doc = await loadDoc(score.id);
  const hidden = new Set(layersOf(score).filter((l) => !l.visible).map((l) => l.id));
  const written = new Map((await db.getAllItems(score.id)).map((r) => [r.page, scaleMarks(r.items.filter((i) => !hidden.has(layerOf(i))), score.markScale ?? 1)]));
  for (let page = 1; page <= score.pageCount; page++) {
    const hits: Hit[] = [];
    const printed = await printedText(score.id, doc, page);
    if (printed.text.trim()) hasText = true;
    for (const [from, to] of places(printed.text, words)) {
      // The box around the letters found, which may lie in several runs.
      const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (let i = from; i < to; i++) {
        const run = printed.runs[printed.runOf[i]];
        if (!run) continue;
        for (const k of [printed.charOf[i] / run.chars, (printed.charOf[i] + 1) / run.chars]) {
          const len = Math.hypot(run.dx, run.dy) || 1;
          for (const up of [-0.25, 0.85]) {
            const x = run.x + run.dx * k + (run.dy / len) * run.size * up;
            const y = run.y + run.dy * k - (run.dx / len) * run.size * up;
            box.x0 = Math.min(box.x0, x);
            box.y0 = Math.min(box.y0, y);
            box.x1 = Math.max(box.x1, x);
            box.y1 = Math.max(box.y1, y);
          }
        }
      }
      if (box.x1 >= box.x0) hits.push({ page, from: 'print', ...snippet(printed.text, from, to), x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0 });
    }
    for (const item of written.get(page) ?? []) {
      // A tempo mark is found by its number.
      if (item.type !== 'text' && item.type !== 'note' && item.type !== 'tempo') continue;
      const text = item.type === 'tempo' ? tempoLabel(item.bpm) : item.text;
      const [first] = places(text, words);
      if (!first) continue;
      const b = bounds(item);
      hits.push({ page, from: item.type, ...snippet(text, ...first), x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 });
    }
    if (!onPage(hits.sort((m, n) => m.y - n.y))) break;
  }
  return { hasText };
}
