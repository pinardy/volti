
/** Corners in image pixels: top-left, top-right, bottom-right, bottom-left (x, y each). */
export type Quad = [number, number, number, number, number, number, number, number];

/** Load a photo, downscaled so its long side is at most `max` pixels. */
export async function loadPhoto(file: File, max = 2200): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * k);
  canvas.height = Math.round(bitmap.height * k);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

function grayOf(canvas: HTMLCanvasElement, w: number, h: number) {
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const ctx = small.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(canvas, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const gray = new Uint8Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 151 + data[i * 4 + 2] * 28) >> 8;
  return gray;
}

/**
 * Otsu's threshold for a histogram of 256 grey levels: the level that best splits its `total` pixels into
 * a dark lot and a light lot. Levels up to and including it are the dark ones.
 */
export function otsuOf(hist: ArrayLike<number>, total: number) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

function otsu(gray: Uint8Array) {
  const hist = new Float64Array(256);
  for (const g of gray) hist[g]++;
  return otsuOf(hist, gray.length);
}

/**
 * Find the sheet of paper in a photo: the largest bright region, with its
 * corners taken as the points furthest towards each corner of the photo.
 * Falls back to a small inset of the whole photo.
 */
export function detectPaper(canvas: HTMLCanvasElement): Quad {
  const W = canvas.width;
  const H = canvas.height;
  const k = 360 / Math.max(W, H);
  const w = Math.max(8, Math.round(W * k));
  const h = Math.max(8, Math.round(H * k));
  const gray = grayOf(canvas, w, h);
  const t = otsu(gray);
  const label = new Int32Array(w * h).fill(-1);
  const stack = new Int32Array(w * h);
  let bestId = -1;
  let bestSize = 0;
  let id = 0;
  for (let start = 0; start < gray.length; start++) {
    if (gray[start] <= t || label[start] !== -1) continue;
    let size = 0;
    let top = 0;
    stack[top++] = start;
    label[start] = id;
    while (top) {
      const p = stack[--top];
      size++;
      const x = p % w;
      const y = (p - x) / w;
      const next = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
      for (const q of next) {
        if (q >= 0 && label[q] === -1 && gray[q] > t) {
          label[q] = id;
          stack[top++] = q;
        }
      }
    }
    if (size > bestSize) {
      bestSize = size;
      bestId = id;
    }
    id++;
  }
  const inset = (): Quad => {
    const dx = W * 0.04;
    const dy = H * 0.04;
    return [dx, dy, W - dx, dy, W - dx, H - dy, dx, H - dy];
  };
  if (bestSize < gray.length * 0.15) return inset();
  let tl = [0, 0, Infinity];
  let tr = [0, 0, -Infinity];
  let br = [0, 0, -Infinity];
  let bl = [0, 0, Infinity];
  for (let p = 0; p < gray.length; p++) {
    if (label[p] !== bestId) continue;
    const x = p % w;
    const y = (p - x) / w;
    if (x + y < tl[2]) tl = [x, y, x + y];
    if (x + y > br[2]) br = [x, y, x + y];
    if (x - y > tr[2]) tr = [x, y, x - y];
    if (x - y < bl[2]) bl = [x, y, x - y];
  }
  const s = (n: number) => (n + 0.5) / k;
  return [s(tl[0]), s(tl[1]), s(tr[0]), s(tr[1]), s(br[0]), s(br[1]), s(bl[0]), s(bl[1])];
}

/** Coefficients mapping the unit square onto the quad (Heckbert's projective mapping). */
function squareToQuad(q: Quad) {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = q;
  const sx = x0 - x1 + x2 - x3;
  const sy = y0 - y1 + y2 - y3;
  if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9) {
    return { a: x1 - x0, b: x2 - x1, c: x0, d: y1 - y0, e: y2 - y1, f: y0, g: 0, h: 0 };
  }
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den;
  const h = (dx1 * sy - sx * dy1) / den;
  return { a: x1 - x0 + g * x1, b: x3 - x0 + h * x3, c: x0, d: y1 - y0 + g * y1, e: y3 - y0 + h * y3, f: y0, g, h };
}

/** Straighten the photographed page into a flat rectangle. */
export function flatten(source: HTMLCanvasElement, quad: Quad): HTMLCanvasElement {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = quad;
  const top = Math.hypot(x1 - x0, y1 - y0);
  const bottom = Math.hypot(x2 - x3, y2 - y3);
  const left = Math.hypot(x3 - x0, y3 - y0);
  const right = Math.hypot(x2 - x1, y2 - y1);
  let outW = Math.max(top, bottom);
  let outH = Math.max(left, right);
  const k = Math.min(1.25, 2200 / Math.max(outW, outH));
  outW = Math.max(16, Math.round(outW * k));
  outH = Math.max(16, Math.round(outH * k));

  const src = source.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, source.width, source.height);
  const sw = source.width;
  const sh = source.height;
  const sd = src.data;
  const out = new ImageData(outW, outH);
  const od = out.data;
  const m = squareToQuad(quad);
  for (let v = 0; v < outH; v++) {
    const fv = (v + 0.5) / outH;
    for (let u = 0; u < outW; u++) {
      const fu = (u + 0.5) / outW;
      const den = m.g * fu + m.h * fv + 1;
      const x = (m.a * fu + m.b * fv + m.c) / den - 0.5;
      const y = (m.d * fu + m.e * fv + m.f) / den - 0.5;
      const xi = Math.max(0, Math.min(sw - 2, Math.floor(x)));
      const yi = Math.max(0, Math.min(sh - 2, Math.floor(y)));
      const ax = Math.max(0, Math.min(1, x - xi));
      const ay = Math.max(0, Math.min(1, y - yi));
      const i00 = (yi * sw + xi) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + sw * 4;
      const i11 = i01 + 4;
      const o = (v * outW + u) * 4;
      for (let c = 0; c < 3; c++) {
        const top2 = sd[i00 + c] + (sd[i10 + c] - sd[i00 + c]) * ax;
        const bot2 = sd[i01 + c] + (sd[i11 + c] - sd[i01 + c]) * ax;
        od[o + c] = top2 + (bot2 - top2) * ay;
      }
      od[o + 3] = 255;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  canvas.getContext('2d')!.putImageData(out, 0, 0);
  return canvas;
}

/**
 * Make a photographed page look like a clean print: even out shadows and uneven
 * light by dividing by the local paper brightness, then push paper to white and
 * ink to black.
 */
export function clean(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const gray = new Uint8Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 151 + d[i * 4 + 2] * 28) >> 8;

  // Paper brightness per block: the 85th percentile, so notes and staff lines don't darken it.
  const B = 48;
  const bw = Math.ceil(w / B);
  const bh = Math.ceil(h / B);
  const paper = new Float32Array(bw * bh);
  const hist = new Uint32Array(256);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      hist.fill(0);
      let n = 0;
      for (let y = by * B; y < Math.min(h, (by + 1) * B); y++) {
        for (let x = bx * B; x < Math.min(w, (bx + 1) * B); x++) {
          hist[gray[y * w + x]]++;
          n++;
        }
      }
      let acc = 0;
      let level = 255;
      for (let g = 0; g < 256; g++) {
        acc += hist[g];
        if (acc >= n * 0.85) {
          level = g;
          break;
        }
      }
      paper[by * bw + bx] = Math.max(level, 40);
    }
  }
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(bh - 1.001, y / B - 0.5));
    const y0 = Math.floor(fy);
    const ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(bw - 1.001, x / B - 0.5));
      const x0 = Math.floor(fx);
      const tx = fx - x0;
      const y1 = Math.min(bh - 1, y0 + 1);
      const x1 = Math.min(bw - 1, x0 + 1);
      const bg =
        paper[y0 * bw + x0] * (1 - tx) * (1 - ty) + paper[y0 * bw + x1] * tx * (1 - ty) + paper[y1 * bw + x0] * (1 - tx) * ty + paper[y1 * bw + x1] * tx * ty;
      const v = (gray[y * w + x] / bg) * 255;
      const out = Math.max(0, Math.min(255, ((v - 95) * 255) / (238 - 95)));
      const o = (y * w + x) * 4;
      d[o] = d[o + 1] = d[o + 2] = out;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Bundle scanned pages into one PDF, each page A4 wide. */
export async function pagesToPdf(pages: { jpeg: Blob; w: number; h: number }[]): Promise<Uint8Array> {
  // pdf-lib is large and only needed here, so it is fetched when first used rather than when the app starts.
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  for (const p of pages) {
    const image = await pdf.embedJpg(new Uint8Array(await p.jpeg.arrayBuffer()));
    const width = 595.28;
    const height = (width * p.h) / p.w;
    const page = pdf.addPage([width, height]);
    page.drawImage(image, { x: 0, y: 0, width, height });
  }
  return pdf.save();
}

export function toJpeg(canvas: HTMLCanvasElement, quality = 0.85): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the page.'))), 'image/jpeg', quality));
}
