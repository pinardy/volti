import { cleanCanvas } from './cleanUp';
import { buildAnnotatedPdf, type PageRange } from './exportPdf';
import { openPdf } from './pdf';
import type { Score } from './types';

/** A short piece is printed as finely as a printer shows; a long one a little less so, to fit in a tablet's memory. */
const FINE = { pages: 8, dpi: 300 };
const LONG_DPI = 200;
const MAX_PIXELS = 12_000_000;

let clearLast: (() => void) | null = null;

/**
 * Print the score with its markings. A web app cannot hand a PDF to the printer, so the pages are drawn
 * as pictures into a part of the page that only shows on paper, and the browser prints that.
 */
export async function printScore(score: Score, range?: PageRange): Promise<void> {
  clearLast?.();
  const doc = await openPdf(await buildAnnotatedPdf(score, range));
  const sheets = document.createElement('div');
  sheets.className = 'print-sheets';
  const urls: string[] = [];
  const style = document.createElement('style');
  clearLast = () => {
    clearLast = null;
    sheets.remove();
    style.remove();
    urls.forEach((url) => URL.revokeObjectURL(url));
  };
  try {
    const dpi = doc.numPages <= FINE.pages ? FINE.dpi : LONG_DPI;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      if (n === 1) style.textContent = `@page { margin: 0; size: ${size.width > size.height ? 'landscape' : 'portrait'}; }`;
      const viewport = page.getViewport({ scale: Math.min(dpi / 72, Math.sqrt(MAX_PIXELS / (size.width * size.height))) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport, intent: 'print' }).promise;
      // A faint copy is printed as it is read: cleaned up. The exported PDF keeps the pages as they are.
      if (score.cleanUp) cleanCanvas(canvas);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      canvas.width = canvas.height = 0;
      page.cleanup();
      if (!blob) throw new Error(`Page ${n} could not be drawn.`);
      const img = new Image();
      img.alt = '';
      img.src = URL.createObjectURL(blob);
      urls.push(img.src);
      sheets.append(img);
      await img.decode();
    }
  } catch (error) {
    clearLast();
    throw error;
  } finally {
    void doc.loadingTask.destroy();
  }
  document.head.append(style);
  document.body.append(sheets);
  // Some browsers say printing is over while the dialog is still up, so the pictures stay a while longer.
  const clear = clearLast;
  window.addEventListener('afterprint', () => setTimeout(() => clearLast === clear && clear(), 60_000), { once: true });
  window.print();
}
