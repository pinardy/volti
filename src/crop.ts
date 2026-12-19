import { renderPageToCanvas } from './pdf';
import type { Crop } from './types';

/** Fraction of each edge that holds no ink on this page. */
function blankMargins(canvas: HTMLCanvasElement): Crop | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const { width: w, height: h } = canvas;
  const data = ctx.getImageData(0, 0, w, h).data;
  const rows = new Uint32Array(h);
  const cols = new Uint32Array(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11 < 170) {
        rows[y]++;
        cols[x]++;
      }
    }
  }
  // A row or column needs a few dark pixels to count, so specks and scanner dust are ignored.
  const firstFrom = (a: Uint32Array, need: number) => a.findIndex((n) => n >= need);
  const lastFrom = (a: Uint32Array, need: number) => {
    for (let i = a.length - 1; i >= 0; i--) if (a[i] >= need) return i;
    return -1;
  };
  const top = firstFrom(rows, 2);
  if (top < 0) return null;
  return {
    top: top / h,
    bottom: 1 - (lastFrom(rows, 2) + 1) / h,
    left: firstFrom(cols, 2) / w,
    right: 1 - (lastFrom(cols, 2) + 1) / w,
  };
}

/**
 * Suggest margins to hide for a whole score: the widest margins that are blank
 * on every one of the first few pages, less a small breathing space.
 */
export async function detectCrop(scoreId: string, pageCount: number, only?: number[]): Promise<Crop> {
  const pages = only ?? Array.from({ length: Math.min(pageCount, 5) }, (_, i) => i + 1);
  let crop: Crop | null = null;
  for (const page of pages) {
    const canvas = await renderPageToCanvas(scoreId, page, 360);
    const m = blankMargins(canvas);
    canvas.width = canvas.height = 0;
    if (!m) continue;
    crop = crop
      ? { top: Math.min(crop.top, m.top), right: Math.min(crop.right, m.right), bottom: Math.min(crop.bottom, m.bottom), left: Math.min(crop.left, m.left) }
      : m;
  }
  const pad = 0.012;
  const side = (n: number) => Math.round(Math.max(0, Math.min(0.3, n - pad)) * 1000) / 1000;
  return crop ? { top: side(crop.top), right: side(crop.right), bottom: side(crop.bottom), left: side(crop.left) } : { top: 0, right: 0, bottom: 0, left: 0 };
}
