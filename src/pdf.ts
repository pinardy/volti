// The legacy build keeps older tablets (iPadOS 15/16, older Android WebViews) working.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { getFile } from './db';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type PdfDoc = pdfjs.PDFDocumentProxy;
export type PdfPage = pdfjs.PDFPageProxy;

const assets = new URL('pdfjs/', document.baseURI).href;

function open(data: Uint8Array) {
  return pdfjs.getDocument({
    data,
    cMapUrl: assets + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: assets + 'standard_fonts/',
    wasmUrl: assets + 'wasm/',
    iccUrl: assets + 'iccs/',
  }).promise;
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

export function releaseDoc(scoreId: string) {
  const doc = docs.get(scoreId);
  docs.delete(scoreId);
  doc?.then((d) => d.loadingTask.destroy()).catch(() => {});
}

/** Page count and the PDF's own title and author, for a file that is about to be imported; throws if it is not a readable PDF. */
export async function inspectPdf(buffer: ArrayBuffer): Promise<{ pages: number; title: string; author: string }> {
  const doc = await open(new Uint8Array(buffer.slice(0)));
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
  await doc.loadingTask.destroy();
  return { pages, title, author };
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
  await page.render({ canvas, viewport }).promise;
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
