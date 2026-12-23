import type { PDFDocument, PDFPage } from 'pdf-lib';
import { checkItems } from './check';
import * as db from './db';
import { rotateItem, rotatePoint } from './geometry';
import { afterEdit, orderOf } from './playOrder';
import { layersOf, layerOf, uid, type Bookmark, type Crop, type Item, type JumpLink, type Layer, type Score } from './types';

/** One page in the edited score: a page of some score (this one or another), or a blank page. */
export interface PlanPage {
  key: string;
  /** Source score, or null for a blank page. */
  src: string | null;
  page: number;
  /** Extra clockwise turn, in degrees. */
  rotate: number;
  /** Moved out into a new score. */
  out: boolean;
}

export const planOf = (score: Score): PlanPage[] =>
  Array.from({ length: score.pageCount }, (_, i) => ({ key: uid(), src: score.id, page: i + 1, rotate: 0, out: false }));

export const isUnchanged = (score: Score, plan: PlanPage[]) =>
  plan.length === score.pageCount && plan.every((p, i) => p.src === score.id && p.page === i + 1 && !p.rotate && !p.out);

interface Built {
  bytes: Uint8Array;
  /** Markings per new page number. */
  records: { page: number; items: Item[] }[];
  /** New page numbers of each page of the edited score. */
  newPagesOf: Map<number, number>;
  /** Clockwise turn applied to each page of the edited score that was kept. */
  turnOf: Map<number, number>;
  uprightOf: Map<number, { w: number; h: number }>;
  layers: Layer[];
}

/** A marking that is damaged, or of a kind only a newer version knows, cannot be turned: it goes along with its page as it is. */
const turned = (item: Item, deg: number, page: { w: number; h: number }): Item => (deg && checkItems([item]).items.length ? rotateItem(item, deg, page.w, page.h) : item);

async function build(pages: PlanPage[], scoreId: string, scores: Record<string, Score>, sources: Map<string, PDFDocument>): Promise<Built> {
  const { PDFDocument, degrees } = await import('pdf-lib');
  const out = await PDFDocument.create();
  const itemsBySrc = new Map<string, Map<number, Item[]>>();
  const records: Built['records'] = [];
  const newPagesOf = new Map<number, number>();
  const turnOf = new Map<number, number>();
  const uprightOf = new Map<number, { w: number; h: number }>();
  const extraLayers = new Map<string, Layer>();
  let last: PDFPage | null = null;

  for (const entry of pages) {
    const n = out.getPageCount() + 1;
    if (!entry.src) {
      // A blank page the size of the one before it (A4 when it is the first).
      const size = last ? last.getSize() : { width: 595.28, height: 841.89 };
      const r = last ? last.getRotation().angle % 180 : 0;
      last = out.addPage(r ? [size.height, size.width] : [size.width, size.height]);
      continue;
    }
    const doc = sources.get(entry.src)!;
    const [copy] = await out.copyPages(doc, [entry.page - 1]);
    const before = copy.getRotation().angle;
    copy.setRotation(degrees((((before + entry.rotate) % 360) + 360) % 360));
    out.addPage(copy);
    last = copy;
    const { width, height } = copy.getSize();
    const upright = before % 180 ? { w: height, h: width } : { w: width, h: height };

    if (!itemsBySrc.has(entry.src)) {
      itemsBySrc.set(entry.src, new Map((await db.getAllItems(entry.src)).map((r) => [r.page, r.items])));
    }
    const items = (itemsBySrc.get(entry.src)!.get(entry.page) ?? []).map((i) => ({ ...turned(i, entry.rotate, upright), id: uid() }));
    if (items.length) records.push({ page: n, items });
    if (entry.src === scoreId) {
      // Of a page that was duplicated, bookmarks and the like stay with the first copy, and turn as that one does.
      if (!newPagesOf.has(entry.page)) {
        newPagesOf.set(entry.page, n);
        turnOf.set(entry.page, entry.rotate);
        uprightOf.set(entry.page, upright);
      }
    } else {
      // Pages brought in from another score keep that score's layers.
      const theirs = layersOf(scores[entry.src]);
      for (const i of items) {
        const l = theirs.find((x) => x.id === layerOf(i));
        if (l) extraLayers.set(l.id, l);
      }
    }
  }
  return { bytes: await out.save(), records, newPagesOf, turnOf, uprightOf, layers: [...extraLayers.values()] };
}

function remap(score: Score, built: Built) {
  const at = (page: number) => built.newPagesOf.get(page);
  const bookmarks: Bookmark[] = score.bookmarks.flatMap((b) => (at(b.page) ? [{ ...b, page: at(b.page)! }] : []));
  const move = (p: JumpLink['from']) => {
    const size = built.uprightOf.get(p.page)!;
    const [x, y] = rotatePoint(p.x, p.y, built.turnOf.get(p.page) ?? 0, size.w, size.h);
    return { page: at(p.page)!, x, y };
  };
  const links: JumpLink[] = score.links.flatMap((l) => (at(l.from.page) && at(l.to.page) ? [{ ...l, from: move(l.from), to: move(l.to) }] : []));
  const pageCrops: Record<number, Crop> = {};
  for (const [page, crop] of Object.entries(score.pageCrops ?? {})) {
    const n = at(Number(page));
    // A turned page's margins no longer match, so it falls back to the score's margins.
    if (n && !built.turnOf.get(Number(page))) pageCrops[n] = crop;
  }
  const places = (score.places ?? []).flatMap((p) => (at(p.page) ? [{ ...p, ...move(p) }] : []));
  const flags = (score.flags ?? []).flatMap((f) => (at(f.page) ? [{ ...f, ...move(f) }] : []));
  const cutPages = (score.cutPages ?? []).flatMap((page) => at(page) ?? []);
  return { bookmarks, links, pageCrops, places, flags, cutPages };
}

export interface EditResult {
  pageCount: number;
  newScore: Score | null;
  /** The score had a play order that could not be kept: pages were added that have no place in it. */
  orderLost: boolean;
}

/** Rebuild a score from an edited page list. Pages marked `out` become a new score. */
export async function applyPageEdits(score: Score, plan: PlanPage[], scores: Record<string, Score>, newName: string): Promise<EditResult> {
  const keep = plan.filter((p) => !p.out);
  const moved = plan.filter((p) => p.out);
  if (!keep.length) throw new Error('Keep at least one page in this score.');

  // pdf-lib is large and only needed here, so it is fetched when first used rather than when the app starts.
  const { PDFDocument } = await import('pdf-lib');
  const sources = new Map<string, PDFDocument>();
  for (const src of new Set(plan.map((p) => p.src).filter(Boolean) as string[])) {
    const bytes = await db.getFile(src);
    if (!bytes) throw new Error('A score used here is no longer stored on this device.');
    sources.set(src, await PDFDocument.load(bytes, { ignoreEncryption: true }));
  }

  const kept = await build(keep, score.id, scores, sources);
  const theirLayers = kept.layers.filter((l) => !layersOf(score).some((x) => x.id === l.id));
  // The play order follows the pages to their new numbers, where that can be done exactly (see playOrder.ts).
  const { playOrder: _was, ...rest } = score;
  const played = afterEdit(orderOf(score), keep.map((p) => (p.src === score.id ? p.page : null)));
  const next: Score = {
    ...rest,
    ...(played.order ? { playOrder: played.order } : {}),
    ...remap(score, kept),
    pageCount: keep.length,
    bytes: kept.bytes.byteLength,
    lastPage: Math.min(score.lastPage, keep.length),
    layers: theirLayers.length ? [...layersOf(score), ...theirLayers] : score.layers,
    rev: (score.rev ?? 0) + 1,
  };

  const entries = [{ score: next, file: kept.bytes.slice().buffer, records: kept.records }];
  let newScore: Score | null = null;
  if (moved.length) {
    const split = await build(moved, score.id, scores, sources);
    newScore = {
      id: uid(),
      name: newName.trim() || `${score.name} (part)`,
      composer: score.composer,
      tags: score.tags,
      pageCount: moved.length,
      addedAt: Date.now(),
      bytes: split.bytes.byteLength,
      lastPage: 1,
      layers: score.layers,
      ...remap(score, split),
    };
    entries.push({ score: newScore, file: split.bytes.slice().buffer, records: split.records });
  }

  try {
    await db.replaceScores(entries);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'QuotaExceededError') throw new Error('No storage left to save the pages, so nothing was changed. Delete some scores and try again.');
    throw error;
  }
  return { pageCount: keep.length, newScore, orderLost: played.lost };
}
