import { readAhead } from './cleanUp';
import { holdPage, loadDoc, onDocClosed, pageDrawn } from './pdf';

/**
 * Drawn pages, kept so that turning to one shows it at once.
 *
 * Drawing a page takes a noticeable moment on a tablet, which is too long for a page turn in the
 * middle of a phrase. So the viewer asks for the pages a turn would show to be drawn ahead of
 * time, and pages that leave the screen are kept for a while in case the player turns back.
 *
 * A canvas is owned by one place at a time: the page view showing it, or this cache. Nothing is
 * copied, so keeping a page costs its pixels once.
 */

/** Tablets cap canvas memory; stay well under the 16.7M pixel limit of iPadOS. */
const MAX_CANVAS_PIXELS = 12_000_000;
/** How many pixels of off-screen pages are kept: about four pages at the size of a tablet screen. */
const KEEP_PIXELS = 16_000_000;
/** A page drawn larger than this (zoomed in) is not kept once it leaves the screen. */
const KEEP_EACH_PIXELS = 6_500_000;

export interface PageSpec {
  scoreId: string;
  page: number;
  /** Page size in PDF points. */
  pt: { w: number; h: number };
  /** Width in CSS pixels at zoom 1. */
  width: number;
  /** Device pixels to draw per CSS pixel. */
  pixelScale: number;
}

function scaleOf(spec: PageSpec) {
  let scale = (spec.width / spec.pt.w) * spec.pixelScale;
  const area = spec.pt.w * spec.pt.h * scale * scale;
  if (area > MAX_CANVAS_PIXELS) scale *= Math.sqrt(MAX_CANVAS_PIXELS / area);
  return scale;
}

const pixelsOf = (spec: PageSpec, scale: number) => spec.pt.w * spec.pt.h * scale * scale;
const keyOf = (spec: PageSpec, scale: number) => `${spec.scoreId}:${spec.page}:${Math.round(scale * 10_000)}`;

class Cancelled extends Error {
  name = 'RenderingCancelledException';
}

interface Job {
  key: string;
  scoreId: string;
  page: number;
  pixels: number;
  scale: number;
  /** The page view waiting to show this page, if any. Without one, the finished page is kept here. */
  claim: symbol | null;
  /** How many requests to draw this page ahead are still wanted. */
  ahead: number;
  started: boolean;
  /** Set once drawn, until it is handed over or kept. */
  canvas: HTMLCanvasElement | null;
  ended: boolean;
  promise: Promise<HTMLCanvasElement>;
  resolve(canvas: HTMLCanvasElement): void;
  reject(error: unknown): void;
  task?: { cancel(): void };
}

const jobs = new Map<string, Job>();
/** Finished pages nobody is showing, least recently used first. */
const kept = new Map<string, { canvas: HTMLCanvasElement; pixels: number; scoreId: string }>();
let keptPixels = 0;

const free = (canvas: HTMLCanvasElement) => {
  canvas.width = canvas.height = 0;
};

function dropKept(key: string) {
  const entry = kept.get(key);
  if (!entry) return;
  kept.delete(key);
  keptPixels -= entry.pixels;
  free(entry.canvas);
}

function keep(key: string, scoreId: string, pixels: number, canvas: HTMLCanvasElement) {
  canvas.remove();
  dropKept(key);
  if (pixels > KEEP_EACH_PIXELS || !canvas.width) return free(canvas);
  kept.set(key, { canvas, pixels, scoreId });
  keptPixels += pixels;
  for (const oldest of kept.keys()) {
    if (keptPixels <= KEEP_PIXELS) break;
    dropKept(oldest);
  }
}

onDocClosed((scoreId) => {
  for (const [key, entry] of [...kept]) if (entry.scoreId === scoreId) dropKept(key);
  for (const job of [...jobs.values()]) if (job.scoreId === scoreId) stop(job);
});

/** Finish a job: hand its page over, keep it, or (with an error) give up on it. */
function end(job: Job, error?: unknown, canvas?: HTMLCanvasElement) {
  if (job.ended) {
    if (canvas) free(canvas);
    return;
  }
  job.ended = true;
  if (jobs.get(job.key) === job) jobs.delete(job.key);
  if (error || !canvas) {
    job.reject(error ?? new Cancelled());
  } else {
    job.canvas = canvas;
    if (!job.claim) keep(job.key, job.scoreId, job.pixels, canvas);
    job.resolve(canvas);
  }
  schedulePump();
}

/** Abandon a job, whether it is waiting its turn or half drawn. */
function stop(job: Job) {
  if (job.ended) return;
  end(job, new Cancelled());
  job.task?.cancel();
}

async function run(job: Job) {
  job.started = true;
  let canvas: HTMLCanvasElement | undefined;
  try {
    const pdfPage = await (await loadDoc(job.scoreId)).getPage(job.page);
    if (job.ended) return;
    const viewport = pdfPage.getViewport({ scale: job.scale });
    canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const task = pdfPage.render({ canvas, viewport });
    job.task = task;
    await task.promise;
    // Here, not when the page is shown: a page drawn ahead is then ready to be cleaned up the moment it is turned to.
    if (!job.ended) readAhead(job.scoreId, job.page, canvas);
    end(job, undefined, canvas);
  } catch (error) {
    if (canvas) free(canvas);
    end(job, error);
  } finally {
    pageDrawn(job.scoreId, job.page);
  }
}

function newJob(spec: PageSpec, scale: number, key: string): Job {
  let resolve!: Job['resolve'];
  let reject!: Job['reject'];
  const promise = new Promise<HTMLCanvasElement>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  // A job nobody is waiting for any more ends quietly.
  promise.catch(() => {});
  const job: Job = { key, scoreId: spec.scoreId, page: spec.page, pixels: pixelsOf(spec, scale), scale, claim: null, ahead: 0, started: false, canvas: null, ended: false, promise, resolve, reject };
  jobs.set(key, job);
  return job;
}

/**
 * Stop a job nobody wants any more. Checked a moment later, not at once: when the screen
 * changes, one page view lets go of a page and another asks for the same page straight after.
 */
function dropIfUnwanted(job: Job) {
  queueMicrotask(() => {
    if (!job.claim && job.ahead <= 0) stop(job);
  });
}

/**
 * Flipping quickly through a score (a held pedal, a run of taps) passes pages nobody stops to read.
 * A page PDF.js has begun on cannot be called off cheaply (a scan is decoded to the end regardless),
 * so every page begun in passing would delay the one finally landed on. While pages are going by
 * this fast, a page is only begun once it has stayed on screen for a moment, and nothing is drawn ahead.
 */
const FLIPPING_MS = 150;
const SETTLE_MS = 80;
/** When a page was last wanted on screen, and whether that was in the middle of quick flipping. */
let wantedAt = -Infinity;
let flipping = false;

// Pages drawn ahead wait their turn: one at a time, and never while a page on screen is waiting to be drawn.
let pumpTimer = 0;
function schedulePump(wait = 40) {
  pumpTimer ||= window.setTimeout(pump, wait);
}
function pump() {
  pumpTimer = 0;
  const quietFor = performance.now() - wantedAt;
  if (quietFor < FLIPPING_MS) return schedulePump(FLIPPING_MS - quietFor);
  let waiting: Job | undefined;
  for (const job of jobs.values()) {
    if (job.started || job.claim) return;
    waiting ??= job;
  }
  if (waiting) void run(waiting);
}

/** A page already drawn at this size, if one is kept. It then belongs to the caller. */
export function takePage(spec: PageSpec): HTMLCanvasElement | undefined {
  const key = keyOf(spec, scaleOf(spec));
  const entry = kept.get(key);
  if (!entry) return undefined;
  kept.delete(key);
  keptPixels -= entry.pixels;
  return entry.canvas;
}

/** Draw a page to show now. The canvas belongs to the caller once the promise resolves. */
export function drawPage(spec: PageSpec): { promise: Promise<HTMLCanvasElement>; cancel(): void } {
  const scale = scaleOf(spec);
  let key = keyOf(spec, scale);
  // A page being drawn large needs the memory more than the pages kept for later do.
  if (pixelsOf(spec, scale) > KEEP_EACH_PIXELS) for (const k of [...kept.keys()]) dropKept(k);
  let job = jobs.get(key);
  // The same page wanted twice at once (it never is, in practice): draw it twice rather than share a canvas.
  if (job?.claim) key += `:${Math.random()}`;
  if (!job || job.claim) job = newJob(spec, scale, key);
  const mine = Symbol();
  job.claim = mine;
  const wanted = job;
  const now = performance.now();
  // Pages asked for in the same breath (the two of a spread) are treated alike.
  if (now - wantedAt > 5) flipping = now - wantedAt < FLIPPING_MS;
  wantedAt = now;
  if (!wanted.started) {
    if (flipping) setTimeout(() => void (wanted.claim === mine && !wanted.started && !wanted.ended && run(wanted)), SETTLE_MS);
    else void run(wanted);
  }
  let taken = false;
  return {
    promise: wanted.promise.then((canvas) => {
      if (wanted.claim !== mine) throw new Cancelled();
      taken = true;
      return canvas;
    }),
    cancel() {
      if (wanted.claim !== mine || taken) return;
      wanted.claim = null;
      if (wanted.canvas) keep(wanted.key, wanted.scoreId, wanted.pixels, wanted.canvas);
      else dropIfUnwanted(wanted);
    },
  };
}

/** Give back a page that is no longer shown. It is kept for a while in case it is wanted again. */
export function keepPage(spec: PageSpec, canvas: HTMLCanvasElement) {
  const scale = scaleOf(spec);
  keep(keyOf(spec, scale), spec.scoreId, pixelsOf(spec, scale), canvas);
}

/**
 * Draw a page ahead of time, when nothing on screen is waiting to be drawn, and keep it.
 * `holdData` also keeps what PDF.js decoded for it, for a page likely to be shown (and zoomed) next.
 * Returns a function that withdraws the request.
 */
export function drawAhead(spec: PageSpec, holdData = false): () => void {
  const scale = scaleOf(spec);
  const key = keyOf(spec, scale);
  const release = holdData ? holdPage(spec.scoreId, spec.page) : () => {};
  if (kept.has(key) || pixelsOf(spec, scale) > KEEP_EACH_PIXELS) return release;
  const job = jobs.get(key) ?? newJob(spec, scale, key);
  job.ahead += 1;
  schedulePump();
  let wanted = true;
  return () => {
    if (!wanted) return;
    wanted = false;
    release();
    job.ahead -= 1;
    dropIfUnwanted(job);
  };
}
