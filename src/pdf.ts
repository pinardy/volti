// The legacy build keeps older tablets (iPadOS 15/16, older Android WebViews) working.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { getFile } from './db';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type PdfDoc = pdfjs.PDFDocumentProxy;
export type PdfPage = pdfjs.PDFPageProxy;

const assets = new URL('pdfjs/', document.baseURI).href;

function open(data: Uint8Array, password?: PasswordPrompt) {
  const task = pdfjs.getDocument({
    data,
    cMapUrl: assets + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: assets + 'standard_fonts/',
    wasmUrl: assets + 'wasm/',
    iccUrl: assets + 'iccs/',
  });
  if (password) task.onPassword = password;
  return task.promise;
}

/** Open a PDF that is not in the library, such as a copy about to be printed. Destroy its loadingTask when done. */
export const openPdf = (data: Uint8Array) => open(data);

type PasswordPrompt = (submit: (password: string | Error) => void, reason: number) => void;

/** The file is protected, and no password was given for it. */
export class PasswordDeclined extends Error {}

/**
 * The bytes of a protected PDF, written out again without its password. PDF.js keeps the protection
 * when it writes one document, but not when it puts two together, so a blank page goes along and is
 * taken off again.
 */
async function unlocked(doc: PdfDoc, title: string, author: string): Promise<ArrayBuffer> {
  const { PDFDocument } = await import('pdf-lib');
  const blank = await PDFDocument.create();
  blank.addPage([10, 10]);
  const both = await doc.extractPages([{ document: null }, { document: await blank.save() }]);
  if (!both) throw new Error('The PDF could not be unlocked.');
  const copy = await PDFDocument.load(both, { updateMetadata: false });
  copy.removePage(copy.getPageCount() - 1);
  if (title) copy.setTitle(title);
  if (author) copy.setAuthor(author);
  return (await copy.save()).slice().buffer;
}

const docs = new Map<string, Promise<PdfDoc>>();

/** Open (or reuse) the PDF document behind a stored score. */
export function loadDoc(scoreId: string): Promise<PdfDoc> {
  let doc = docs.get(scoreId);
  if (!doc) {
    doc = getFile(scoreId).then((buffer) => {
      if (!buffer) throw new Error('The file for this score is no longer stored on this device.');
      // PDF.js takes ownership of the bytes it is given, so hand it a copy.
      return open(new Uint8Array(buffer.slice(0)));
    });
    doc.catch(() => docs.delete(scoreId));
    docs.set(scoreId, doc);
  }
  return doc;
}

export const isDocOpen = (scoreId: string) => docs.has(scoreId);

const closeListeners = new Set<(scoreId: string) => void>();

/** Hear when a score's PDF is closed or replaced, so anything drawn from it can be thrown away. */
export function onDocClosed(listener: (scoreId: string) => void) {
  closeListeners.add(listener);
  return () => void closeListeners.delete(listener);
}

/**
 * Throw away what was drawn from a score's PDF, without closing the PDF. `forgetDoc` does it when the file is
 * replaced, but a viewer still showing the old pages hands their pictures back to be kept as it goes, after
 * that. So the viewer that takes its place asks once more (see FreshPages in App.tsx).
 */
export function forgetDrawn(scoreId: string) {
  closeListeners.forEach((listener) => listener(scoreId));
}

export function releaseDoc(scoreId: string) {
  const doc = docs.get(scoreId);
  docs.delete(scoreId);
  for (const key of [...touched]) if (key.startsWith(`${scoreId}:`)) touched.delete(key);
  closeListeners.forEach((listener) => listener(scoreId));
  doc?.then((d) => d.loadingTask.destroy()).catch(() => {});
}

/**
 * PDF.js keeps what it decoded for a page (for a scan, the whole picture at full size, tens of
 * megabytes) until told to let go. Left alone, memory grows with every page visited until the
 * tablet closes the app. So a page's data is kept only while something holds the page, such as
 * the viewer showing it, and is dropped shortly after the last holder lets go.
 */
const holds = new Map<string, number>();
/** Pages PDF.js may be keeping data for. */
const touched = new Set<string>();
let sweepTimer = 0;
const SWEEP_MS = 500;

function sweep() {
  sweepTimer = 0;
  for (const key of [...touched]) {
    if (holds.has(key)) continue;
    touched.delete(key);
    const at = key.lastIndexOf(':');
    const scoreId = key.slice(0, at);
    docs
      .get(scoreId)
      ?.then((doc) => doc.getPage(Number(key.slice(at + 1))))
      // If the page is being drawn right now, PDF.js lets go by itself once that is done.
      .then((page) => {
        if (!holds.has(key)) page.cleanup();
      })
      .catch(() => {});
  }
}

/** A page was drawn: let PDF.js drop what it decoded for it, unless the page is held. */
export function pageDrawn(scoreId: string, pageNumber: number) {
  touched.add(`${scoreId}:${pageNumber}`);
  sweepTimer ||= window.setTimeout(sweep, SWEEP_MS);
}

/** Keep a page's decoded data (so drawing it again, sharper, is quick) until the returned function is called. */
export function holdPage(scoreId: string, pageNumber: number): () => void {
  const key = `${scoreId}:${pageNumber}`;
  holds.set(key, (holds.get(key) ?? 0) + 1);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const left = holds.get(key)! - 1;
    if (left) holds.set(key, left);
    else holds.delete(key);
    pageDrawn(scoreId, pageNumber);
  };
}

/**
 * Page count and the PDF's own title and author, for a file that is about to be imported, with the bytes
 * to keep: the file as it came, or an unlocked copy if it needed a password. Throws if it is not a readable PDF.
 */
export async function inspectPdf(original: ArrayBuffer, askPassword: (wrong: boolean) => Promise<string | null>): Promise<{ pages: number; title: string; author: string; buffer: ArrayBuffer }> {
  let asked = false;
  let declined = false;
  const doc = await open(new Uint8Array(original.slice(0)), (submit, reason) => {
    asked = true;
    void askPassword(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD).then((password) => {
      declined = password === null;
      submit(password ?? new PasswordDeclined());
    });
  }).catch((error) => {
    throw declined ? new PasswordDeclined() : error;
  });
  const pages = doc.numPages;
  let title = '';
  let author = '';
  try {
    const info = (await doc.getMetadata()).info as { Title?: unknown; Author?: unknown };
    if (typeof info.Title === 'string') title = info.Title.trim();
    if (typeof info.Author === 'string') author = info.Author.trim();
  } catch {
    // No readable metadata: the file name is used instead.
  }
  try {
    return { pages, title, author, buffer: asked ? await unlocked(doc, title, author) : original };
  } finally {
    await doc.loadingTask.destroy();
  }
}

/** The size in points of each page of a PDF that is not a score's own (yet), as displayed, from page 1 as far as `upTo`. */
export async function pageSizesOf(data: ArrayBuffer, upTo = Infinity): Promise<{ w: number; h: number }[]> {
  const doc = await open(new Uint8Array(data.slice(0)));
  try {
    const found: { w: number; h: number }[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, upTo); n++) {
      const viewport = (await doc.getPage(n)).getViewport({ scale: 1 });
      found.push({ w: viewport.width, h: viewport.height });
    }
    return found;
  } finally {
    await doc.loadingTask.destroy();
  }
}

const sizes = new Map<string, { w: number; h: number }>();

/** Page size in points, as displayed (rotation applied). */
export async function pageSize(scoreId: string, pageNumber: number) {
  const key = `${scoreId}:${pageNumber}`;
  const cached = sizes.get(key);
  if (cached) return cached;
  const page = await (await loadDoc(scoreId)).getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const size = { w: viewport.width, h: viewport.height };
  sizes.set(key, size);
  return size;
}

export function isRenderCancelled(error: unknown) {
  return error instanceof Error && error.name === 'RenderingCancelledException';
}

/** Draw a page onto a new canvas `width` pixels wide (used for thumbnails and margin detection). */
export async function renderPageToCanvas(scoreId: string, pageNumber: number, width: number): Promise<HTMLCanvasElement> {
  const page = await (await loadDoc(scoreId)).getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  try {
    await page.render({ canvas, viewport }).promise;
  } finally {
    pageDrawn(scoreId, pageNumber);
  }
  return canvas;
}

/** Drop the open document and cached page sizes, after the file was replaced. */
export function forgetDoc(scoreId: string) {
  releaseDoc(scoreId);
  for (const key of [...sizes.keys()]) if (key.startsWith(`${scoreId}:`)) sizes.delete(key);
}

export interface OutlineEntry {
  title: string;
  page: number;
  depth: number;
}

/** The PDF's own table of contents, flattened, with page numbers. Empty when it has none. */
export async function readOutline(scoreId: string): Promise<OutlineEntry[]> {
  const doc = await loadDoc(scoreId);
  const outline = await doc.getOutline();
  if (!outline) return [];
  const out: OutlineEntry[] = [];
  type Node = { title: string; dest: string | unknown[] | null; items: Node[] };
  const walk = async (nodes: Node[], depth: number) => {
    for (const node of nodes) {
      let page = 0;
      try {
        const dest = typeof node.dest === 'string' ? await doc.getDestination(node.dest) : node.dest;
        const ref = Array.isArray(dest) ? dest[0] : null;
        if (ref && typeof ref === 'object') page = (await doc.getPageIndex(ref as never)) + 1;
        else if (typeof ref === 'number') page = ref + 1;
      } catch {
        page = 0;
      }
      if (page) out.push({ title: node.title.trim() || `Page ${page}`, page, depth });
      if (node.items?.length) await walk(node.items, depth + 1);
    }
  };
  await walk(outline as unknown as Node[], 0);
  return out;
}
