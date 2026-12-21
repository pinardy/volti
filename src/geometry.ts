import { getStroke } from 'perfect-freehand';
import { stampExtent } from './stamps';
import type { Item, ShapeKind, StrokeItem } from './types';

const f = (n: number) => Math.round(n * 100) / 100;

/** Smooth SVG path through a flat list of points (quadratic curves through midpoints). */
export function pathD(p: number[]): string {
  if (p.length < 2) return '';
  if (p.length < 4) return `M${f(p[0])} ${f(p[1])}l0.01 0`;
  let d = `M${f(p[0])} ${f(p[1])}`;
  for (let i = 2; i < p.length - 2; i += 2) {
    const mx = (p[i] + p[i + 2]) / 2;
    const my = (p[i + 1] + p[i + 3]) / 2;
    d += `Q${f(p[i])} ${f(p[i + 1])} ${f(mx)} ${f(my)}`;
  }
  return d + `L${f(p[p.length - 2])} ${f(p[p.length - 1])}`;
}

export function polylineD(p: number[], scale = 1): string {
  if (p.length === 2) return `M${f(p[0] * scale)} ${f(p[1] * scale)}l0.01 0`;
  let d = '';
  for (let i = 0; i < p.length; i += 2) d += `${i ? 'L' : 'M'}${f(p[i] * scale)} ${f(p[i + 1] * scale)}`;
  return d;
}

/**
 * Outline of a pressure-sensitive stroke as a closed polygon. Light pressure
 * thins the line to about a third of its full width, so a pencil-like touch
 * gives a fine line and pressing harder gives a bolder one.
 */
export function inkOutline(points: number[], pressure: number[], width: number): number[][] {
  const input: number[][] = [];
  for (let i = 0; i < points.length; i += 2) input.push([points[i], points[i + 1], pressure[i / 2] ?? 0.5]);
  return getStroke(input, { size: width * 2, thinning: 0.62, smoothing: 0.55, streamline: 0.35, simulatePressure: false, last: true });
}

export function polygonD(poly: number[][]): string {
  if (!poly.length) return '';
  let d = `M${f(poly[0][0])} ${f(poly[0][1])}`;
  for (let i = 1; i < poly.length; i++) d += `L${f(poly[i][0])} ${f(poly[i][1])}`;
  return d + 'Z';
}

/** The stroke is drawn as a filled, pressure-shaped outline rather than a plain line. */
export const hasPressure = (s: StrokeItem) => s.tool === 'pen' && !s.straight && !!s.pressure && s.pressure.length * 2 === s.points.length;

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

let measureCtx: CanvasRenderingContext2D | null = null;

/** Distance between the lines of a text marking, in multiples of its size. */
export const TEXT_LINE = 1.25;

export function textWidth(text: string, size: number) {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * size * 0.55;
  measureCtx.font = `${size}px Helvetica, Arial, sans-serif`;
  return measureCtx.measureText(text).width;
}

/** Is the point within `radius` of the item? */
export function hits(item: Item, x: number, y: number, radius: number): boolean {
  if (item.type === 'stroke') {
    // Most strokes on a page are nowhere near the point: rule those out without walking their points.
    const b = bounds(item);
    if (x < b.x0 - radius || x > b.x1 + radius || y < b.y0 - radius || y > b.y1 + radius) return false;
    const p = item.points;
    const reach = radius + item.width / 2;
    if (p.length < 4) return Math.hypot(x - p[0], y - p[1]) <= reach;
    for (let i = 0; i < p.length - 2; i += 2) {
      if (distToSegment(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= reach) return true;
    }
    return false;
  }
  const b = bounds(item);
  return x >= b.x0 - radius && x <= b.x1 + radius && y >= b.y0 - radius && y <= b.y1 + radius;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * The box around each marking, worked out once. A marking is never changed in place (an edit
 * makes a new one), so its box stays right. Callers must not change the box they are given.
 */
const boxes = new WeakMap<Item, Box>();

export function bounds(item: Item): Box {
  let box = boxes.get(item);
  if (!box) {
    box = measure(item);
    boxes.set(item, box);
  }
  return box;
}

function measure(item: Item): Box {
  if (item.type === 'stroke') {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < item.points.length; i += 2) {
      x0 = Math.min(x0, item.points[i]);
      x1 = Math.max(x1, item.points[i]);
      y0 = Math.min(y0, item.points[i + 1]);
      y1 = Math.max(y1, item.points[i + 1]);
    }
    const r = item.width / 2;
    return { x0: x0 - r, y0: y0 - r, x1: x1 + r, y1: y1 + r };
  }
  if (item.type === 'text') {
    const lines = item.text.split('\n');
    const width = Math.max(...lines.map((line) => textWidth(line, item.size)));
    return { x0: item.x, y0: item.y - item.size, x1: item.x + width, y1: item.y + (lines.length - 1) * item.size * TEXT_LINE + item.size * 0.3 };
  }
  if (item.type === 'image') return { x0: item.x, y0: item.y, x1: item.x + item.w, y1: item.y + item.h };
  const { hw, hh } = stampExtent(item.kind, item.size);
  return { x0: item.x - hw, y0: item.y - hh, x1: item.x + hw, y1: item.y + hh };
}

export function unionBounds(items: Item[]): Box | null {
  if (!items.length) return null;
  const all = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const item of items) {
    const b = bounds(item);
    all.x0 = Math.min(all.x0, b.x0);
    all.y0 = Math.min(all.y0, b.y0);
    all.x1 = Math.max(all.x1, b.x1);
    all.y1 = Math.max(all.y1, b.y1);
  }
  return all;
}

export function pointInPolygon(x: number, y: number, poly: number[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const xi = poly[i];
    const yi = poly[i + 1];
    const xj = poly[j];
    const yj = poly[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Items caught by a lasso: a stroke needs most of its points inside; anything else its centre. */
export function itemsInLasso(items: Item[], lasso: number[]): Item[] {
  if (lasso.length < 6) return [];
  return items.filter((item) => {
    if (item.type === 'stroke') {
      let inside = 0;
      for (let i = 0; i < item.points.length; i += 2) if (pointInPolygon(item.points[i], item.points[i + 1], lasso)) inside++;
      return inside / (item.points.length / 2) >= 0.6;
    }
    const b = bounds(item);
    return pointInPolygon((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, lasso);
  });
}

/**
 * Erase part of a stroke: the points within `radius` of (x, y) are removed and
 * what is left becomes one or more separate strokes.
 */
export function eraseFromStroke(stroke: StrokeItem, x: number, y: number, radius: number, newId: () => string): StrokeItem[] | null {
  if (!hits(stroke, x, y, radius)) return null;
  // Fill in long segments first, so a fast stroke or a straight line can be cut in the middle.
  const step = Math.max(0.3, radius / 2.5);
  const pts: number[] = [];
  const prs: number[] = [];
  const pr = stroke.pressure;
  for (let i = 0; i < stroke.points.length; i += 2) {
    if (i) {
      const ax = stroke.points[i - 2];
      const ay = stroke.points[i - 1];
      const bx = stroke.points[i];
      const by = stroke.points[i + 1];
      const n = Math.floor(Math.hypot(bx - ax, by - ay) / step);
      for (let k = 1; k < n; k++) {
        pts.push(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
        if (pr) prs.push(pr[i / 2 - 1] + ((pr[i / 2] - pr[i / 2 - 1]) * k) / n);
      }
    }
    pts.push(stroke.points[i], stroke.points[i + 1]);
    if (pr) prs.push(pr[i / 2]);
  }
  const reach = radius + stroke.width / 2;
  const pieces: StrokeItem[] = [];
  let cur: number[] = [];
  let curP: number[] = [];
  const flush = () => {
    if (cur.length >= 4) pieces.push({ ...stroke, id: newId(), points: cur, ...(pr ? { pressure: curP } : {}) });
    cur = [];
    curP = [];
  };
  for (let i = 0; i < pts.length; i += 2) {
    if (Math.hypot(pts[i] - x, pts[i + 1] - y) <= reach) flush();
    else {
      cur.push(Math.round(pts[i] * 100) / 100, Math.round(pts[i + 1] * 100) / 100);
      if (pr) curP.push(prs[i / 2]);
    }
  }
  flush();
  return pieces;
}

/** Points for a drawn shape, from where the drag started to where it is now. */
export function shapePoints(kind: ShapeKind, x0: number, y0: number, x1: number, y1: number): number[] {
  // Lines and hairpins snap to horizontal or vertical when within 6 degrees.
  if (kind === 'line' || kind === 'arrow' || kind === 'cresc' || kind === 'dim') {
    const angle = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
    const near = (a: number) => Math.abs(((angle - a + 540) % 360) - 180) < 6;
    if (near(0) || near(180)) y1 = y0;
    else if (near(90) || near(-90)) x1 = x0;
  }
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const ux = (x1 - x0) / len;
  const uy = (y1 - y0) / len;
  switch (kind) {
    case 'line':
      return [x0, y0, x1, y1];
    case 'arrow': {
      const head = Math.min(10, len * 0.35);
      const back = (a: number) => [x1 - head * (ux * Math.cos(a) - uy * Math.sin(a)), y1 - head * (uy * Math.cos(a) + ux * Math.sin(a))];
      return [x0, y0, x1, y1, ...back(0.45), x1, y1, ...back(-0.45)];
    }
    case 'cresc':
    case 'dim': {
      const open = Math.min(7, Math.max(3, len * 0.09));
      const [tipX, tipY, endX, endY] = kind === 'cresc' ? [x0, y0, x1, y1] : [x1, y1, x0, y0];
      return [endX - uy * open, endY + ux * open, tipX, tipY, endX + uy * open, endY - ux * open];
    }
    case 'rect':
      return [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0];
    case 'ellipse': {
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const rx = Math.abs(x1 - x0) / 2;
      const ry = Math.abs(y1 - y0) / 2;
      const out: number[] = [];
      for (let i = 0; i <= 48; i++) out.push(cx + rx * Math.cos((i / 48) * Math.PI * 2), cy + ry * Math.sin((i / 48) * Math.PI * 2));
      return out;
    }
  }
}

/**
 * Turn a marking with its page, clockwise by `deg`, on a page that was `w` × `h`
 * points before turning. Text and stamps move with the page but stay upright.
 */
export function rotateItem<T extends Item>(item: T, deg: number, w: number, h: number): T {
  const r = ((deg % 360) + 360) % 360;
  if (!r) return item;
  const map = (x: number, y: number): [number, number] => (r === 90 ? [h - y, x] : r === 180 ? [w - x, h - y] : [y, w - x]);
  if (item.type === 'stroke') {
    const points: number[] = [];
    for (let i = 0; i < item.points.length; i += 2) points.push(...map(item.points[i], item.points[i + 1]));
    return { ...item, points };
  }
  if (item.type === 'image') {
    const [cx, cy] = map(item.x + item.w / 2, item.y + item.h / 2);
    return { ...item, x: cx - item.w / 2, y: cy - item.h / 2 };
  }
  const [x, y] = map(item.x, item.y);
  return { ...item, x, y };
}

export function rotatePoint(x: number, y: number, deg: number, w: number, h: number): [number, number] {
  const r = ((deg % 360) + 360) % 360;
  return r === 90 ? [h - y, x] : r === 180 ? [w - x, h - y] : r === 270 ? [y, w - x] : [x, y];
}
