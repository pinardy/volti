import { describe, expect, it, vi } from 'vitest';
import { bounds, eraseFromStroke, hits, itemsInLasso, pathD, pointInPolygon, polylineD, recogniseShape, rotateItem, rotatePoint, shapePoints, stretchItem, stretchShape, unionBounds } from '../../src/geometry';
import type { Item, StrokeItem } from '../../src/types';

// Nothing to measure text with here, so its width is estimated.
vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });

const stroke = (points: number[], extra: Partial<StrokeItem> = {}): StrokeItem => ({ id: 's', type: 'stroke', tool: 'pen', color: '#000', width: 2, points, ...extra });
const box = (type: 'cut' | 'carry'): Item => ({ id: type, type, x: 100, y: 100, w: 200, h: 100 });

describe('paths', () => {
  it('draw a dot, a line and a curve', () => {
    expect(pathD([])).toBe('');
    expect(pathD([10, 20])).toBe('M10 20l0.01 0');
    expect(pathD([10, 20, 30, 40])).toBe('M10 20L30 40');
    expect(pathD([0, 0, 10, 10, 20, 0])).toBe('M0 0Q10 10 15 5L20 0');
    expect(polylineD([1, 2, 3, 4], 2)).toBe('M2 4L6 8');
  });
});

describe('tapping on a marking', () => {
  it('finds a stroke along its whole length, not beside it', () => {
    const s = stroke([0, 0, 100, 0]);
    expect(hits(s, 50, 3, 3)).toBe(true);
    expect(hits(s, 50, 5, 3)).toBe(false);
    expect(hits(s, 105, 0, 3)).toBe(false);
  });
  it('does not find a bent stroke in the empty middle of its box', () => {
    const s = stroke([0, 0, 100, 0, 100, 100]);
    expect(hits(s, 100, 50, 3)).toBe(true);
    expect(hits(s, 30, 70, 3)).toBe(false);
  });
  it('finds a dot', () => expect(hits(stroke([10, 10]), 12, 10, 3)).toBe(true));
  it('finds bars brought forward by the edge of their box only', () => {
    expect(hits(box('carry'), 100, 150, 4)).toBe(true);
    expect(hits(box('carry'), 200, 150, 4)).toBe(false);
  });
  it('finds a cut by its edge and its cross', () => {
    expect(hits(box('cut'), 100, 150, 4)).toBe(true);
    expect(hits(box('cut'), 200, 150, 4)).toBe(true);
    expect(hits(box('cut'), 200, 115, 4)).toBe(false);
  });
  it('finds stamps, notes and text anywhere on them', () => {
    expect(hits({ id: 'p', type: 'stamp', kind: 'accent', x: 50, y: 50, size: 20, color: '#000' }, 57, 50, 0)).toBe(true);
    expect(hits({ id: 'n', type: 'note', x: 50, y: 50, size: 18, text: '' }, 58, 58, 0)).toBe(true);
    const text: Item = { id: 't', type: 'text', x: 50, y: 50, size: 10, color: '#000', text: 'one\ntwo' };
    // On its second line, and below that.
    expect(hits(text, 55, 60, 0)).toBe(true);
    expect(hits(text, 55, 70, 0)).toBe(false);
  });
});

describe('the box around markings', () => {
  it('takes in the width of a stroke, and every line of a text', () => {
    expect(bounds(stroke([10, 20, 30, 5]))).toEqual({ x0: 9, y0: 4, x1: 31, y1: 21 });
    const text = bounds({ id: 't', type: 'text', x: 50, y: 50, size: 10, color: '#000', text: 'a\nlonger\nb' });
    expect(text).toEqual({ x0: 50, y0: 40, x1: 50 + 6 * 5.5, y1: 50 + 2 * 12.5 + 3 });
  });
  it('goes around all of several', () => {
    expect(unionBounds([box('cut'), stroke([10, 20, 30, 5])])).toEqual({ x0: 9, y0: 4, x1: 300, y1: 200 });
    expect(unionBounds([])).toBeNull();
  });
});

describe('circling markings', () => {
  const square = [0, 0, 100, 0, 100, 100, 0, 100];
  it('tells inside from outside', () => {
    expect(pointInPolygon(50, 50, square)).toBe(true);
    expect(pointInPolygon(150, 50, square)).toBe(false);
  });
  it('catches a stroke that is mostly inside, and other markings by their middle', () => {
    const most = stroke([10, 10, 50, 50, 90, 90, 150, 150]);
    const half = stroke([50, 50, 150, 150]);
    const note = (x: number): Item => ({ id: 'n', type: 'note', x, y: 50, size: 18, text: '' });
    const [inside, outside] = [note(95), note(105)];
    expect(itemsInLasso([most, half, inside, outside], square)).toEqual([most, inside]);
    expect(itemsInLasso([most], [0, 0, 100, 0])).toEqual([]);
  });
});

describe('erasing part of a line', () => {
  let n = 0;
  const erase = (s: StrokeItem, x: number, y: number) => eraseFromStroke(s, x, y, 5, () => `new${n++}`);
  it('leaves the two ends', () => {
    const left = erase(stroke([0, 0, 100, 0], { pressure: [0.2, 0.8] }), 50, 0)!;
    expect(left).toHaveLength(2);
    const [a, b] = left;
    expect([a.points[0], b.points[b.points.length - 2]]).toEqual([0, 100]);
    expect(a.points[a.points.length - 2]).toBeLessThanOrEqual(44);
    expect(b.points[0]).toBeGreaterThanOrEqual(56);
    expect(a.id).not.toBe(b.id);
    for (const s of left) expect(s.pressure).toHaveLength(s.points.length / 2);
  });
  it('shortens it from the end, or takes it all', () => {
    expect(erase(stroke([0, 0, 100, 0]), 100, 0)).toHaveLength(1);
    expect(erase(stroke([0, 0, 6, 0]), 3, 0)).toEqual([]);
  });
  it('leaves a line alone that it does not touch', () => expect(erase(stroke([0, 0, 100, 0]), 50, 20)).toBeNull());
});

describe('drawing shapes', () => {
  it('snaps a line level or upright when nearly so', () => {
    expect(shapePoints('line', 0, 0, 100, 5)).toEqual([0, 0, 100, 0]);
    expect(shapePoints('line', 0, 0, -5, 100)).toEqual([0, 0, 0, 100]);
    expect(shapePoints('line', 0, 0, 100, 20)).toEqual([0, 0, 100, 20]);
  });
  it('opens a crescendo towards its end, and a diminuendo towards its start', () => {
    const [ex, , tx, ty] = shapePoints('cresc', 0, 50, 100, 50);
    expect([ex, tx, ty]).toEqual([100, 0, 50]);
    const [sx, , dx, dy] = shapePoints('dim', 0, 50, 100, 50);
    expect([sx, dx, dy]).toEqual([0, 100, 50]);
  });
});

describe('reading a shape from a hand-drawn stroke', () => {
  // The same "random" hand every time.
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const r = (a: number, b: number) => a + (b - a) * next();
  const T = Math.PI * 2;
  type P = [number, number];
  const path = (corners: P[], step = 2.5): P[] => {
    const out: P[] = [];
    for (let i = 1; i < corners.length; i++) {
      const [a, b] = [corners[i - 1], corners[i]];
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
      for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    return [...out, corners[corners.length - 1]];
  };
  const unsteady = (points: P[], by: number) => {
    const [p1, p2, f] = [r(0, 6), r(0, 6), r(0.05, 0.12)];
    return points.flatMap(([x, y], i) => [x + 100 + by * Math.sin(i * f + p1) + r(-0.4, 0.4), y + 100 + by * Math.cos(i * f * 1.3 + p2) + r(-0.4, 0.4)]);
  };
  const arc = (rx: number, ry: number, from: number, to: number, tilt = 0, n = 60): P[] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const a = from + ((to - from) * i) / n;
      const [x, y] = [rx * Math.cos(a), ry * Math.sin(a)];
      return [x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt)];
    });
  const down = (points: P[], by: number): P[] => points.map(([x, y]) => [x, y + by]);
  const shake = (size: number) => Math.min(3, size * 0.03);

  const shapes = {
    line: () => {
      const [l, a] = [r(40, 300), r(0, T)];
      return unsteady(path([[0, 0], [l * Math.cos(a), l * Math.sin(a)]]), shake(l));
    },
    arrow: () => {
      const l = r(60, 250);
      const [a, head, open] = [r(0, T), r(0.15, 0.3) * l, r(0.4, 0.7)];
      const tip: P = [l * Math.cos(a), l * Math.sin(a)];
      const barb = (s: number): P => [tip[0] - head * Math.cos(a + s * open), tip[1] - head * Math.sin(a + s * open)];
      return unsteady(path(next() < 0.5 ? [[0, 0], tip, barb(1), tip, barb(-1)] : [[0, 0], tip, barb(1), barb(-1), tip]), shake(l) * 0.7);
    },
    rect: () => {
      const [w, h, d] = [r(40, 250), r(30, 200), r(-5, 5)];
      return unsteady(path([[0, 0], [w, d], [w + d, h], [d, h - d], [r(-4, 4), r(-4, 4)]]), shake(Math.min(w, h)));
    },
    ellipse: () => {
      const rx = r(12, 120);
      const [ry, start, way] = [rx * r(0.45, 1), r(0, T), next() < 0.5 ? 1 : -1];
      return unsteady(arc(rx, ry, start, start + way * T * r(0.93, 1.1), r(-0.8, 0.8)), shake(rx));
    },
  };
  const others = {
    slur: () => {
      const w = r(60, 300);
      return unsteady(arc(w / 2, w * r(0.12, 0.3), Math.PI, T), 1);
    },
    'half circle': () => unsteady(arc(40, 40, 0, Math.PI), 1),
    accent: () => unsteady(path([[0, 0], [r(25, 60), 10], [0, 20]]), 0.6),
    tick: () => unsteady(path([[0, 0], [12, 20], [40, -25]]), 0.6),
    triangle: () => {
      const s = r(40, 120);
      return unsteady(path([[0, s], [s / 2, 0], [s, s], [0, s]]), 1);
    },
    'figure eight': () => unsteady(Array.from({ length: 80 }, (_, i): P => [25 * Math.sin((2 * i * T) / 80), 45 * Math.sin((i * T) / 80)]), 0.6),
    'figure three': () => unsteady([...arc(15, 14, -2.5, 1.5), ...down(arc(18, 17, -1.5, 2.5), 31)], 0.6),
    coil: () => unsteady(arc(30, 28, 0, T * 2.6, 0, 160), 1),
    scribble: () => unsteady(path(Array.from({ length: 14 }, (_, i): P => [i * 4, i % 2 ? 30 : 0])), 1),
    'wavy line': () => unsteady(Array.from({ length: 80 }, (_, i): P => [i * 3, 12 * Math.sin(i / 6)]), 0.5),
    hairpin: () => unsteady(path([[90, -10], [0, 0], [90, 10]]), 0.8),
    'letter S': () => unsteady([...arc(15, 15, -0.5, -4.5), ...down(arc(15, 15, -1.6, 2.6), 30)], 0.6),
  };
  /** How many of 200 tries were read as this. */
  const read = (draw: () => number[], as: string) => Array.from({ length: 200 }, () => recogniseShape(draw(), 1)?.kind ?? 'none').filter((kind) => kind === as).length / 200;

  it.each(Object.entries(shapes))('knows a %s', (kind, draw) => expect(read(draw, kind)).toBeGreaterThan(0.95));
  it.each(Object.entries(others))('leaves a %s alone', (_, draw) => expect(read(draw, 'none')).toBeGreaterThan(0.98));
  it('leaves a short dash alone, whatever the zoom', () => {
    const dash = (length: number) => path([[0, 0], [length, 0]]).flat();
    expect(recogniseShape(dash(14), 1)).toBeNull();
    expect(recogniseShape(dash(40), 1)?.kind).toBe('line');
    expect(recogniseShape(dash(40), 2)).toBeNull();
    expect(recogniseShape(dash(14), 0.5)?.kind).toBe('line');
  });
  it('makes a line end at the pen, and a circle grow with it', () => {
    const line = { kind: 'line' as const, x0: 0, y0: 0, x1: 100, y1: 50 };
    expect(stretchShape(line, 100, 50, 120, 90)).toEqual([0, 0, 120, 90]);
    const circle = { kind: 'ellipse' as const, points: [10, 0, 0, 10, -10, 0, 0, -10], cx: 0, cy: 0 };
    expect(stretchShape(circle, 10, 0, 20, 0)).toEqual([20, 0, 0, 20, -20, 0, 0, -20]);
    // Within reason.
    expect(stretchShape(circle, 10, 0, 0, 0)[0]).toBe(3);
    expect(stretchShape(circle, 10, 0, 500, 0)[0]).toBe(40);
  });
});

describe('turning a page on its side', () => {
  const [w, h] = [600, 800];
  it('moves markings with it', () => {
    expect(rotatePoint(10, 20, 90, w, h)).toEqual([780, 10]);
    expect(rotatePoint(10, 20, 180, w, h)).toEqual([590, 780]);
    expect(rotatePoint(10, 20, -90, w, h)).toEqual([20, 590]);
    expect(rotateItem(stroke([10, 20, 30, 40]), 90, w, h).points).toEqual([780, 10, 760, 30]);
  });
  it('turns the box of a cut', () => expect(rotateItem(box('cut'), 90, w, h)).toMatchObject({ x: 600, y: 100, w: 100, h: 200 }));
  it('is back where it was after four quarter turns', () => {
    let item = box('carry');
    for (let i = 0; i < 4; i++) item = rotateItem(item, 90, ...((i % 2 ? [h, w] : [w, h]) as [number, number]));
    expect(item).toEqual(box('carry'));
    expect(rotateItem(item, 360, w, h)).toBe(item);
  });
});

describe('stretching a marking with its page', () => {
  it('keeps a line and a box over the same part of the page', () => {
    expect(stretchItem(stroke([10, 20, 300, 400]), 2, 0.5)).toMatchObject({ points: [20, 10, 600, 200], width: 2 });
    expect(stretchItem(box('carry'), 1.5, 2)).toEqual({ id: 'carry', type: 'carry', x: 150, y: 200, w: 300, h: 200 });
  });
  it('moves a stamp, a note and text, and sizes them by the mean of the two', () => {
    expect(stretchItem({ id: 'p', type: 'stamp', kind: 'accent', x: 50, y: 50, size: 20, color: '#000' }, 2, 2)).toMatchObject({ x: 100, y: 100, size: 40 });
    expect(stretchItem({ id: 'n', type: 'note', x: 50, y: 50, size: 18, text: 'slower' }, 4, 1)).toMatchObject({ x: 200, y: 50, size: 36, text: 'slower' });
    expect(stretchItem({ id: 't', type: 'text', x: 33.33, y: 10, size: 10, color: '#000', text: 'a' }, 1.03, 0.94)).toMatchObject({ x: 34.33, y: 9.4, size: 9.84 });
  });
  it('keeps the pressure of a stroke, and its layer', () => {
    const drawn = { ...stroke([0, 0, 10, 10], { pressure: [0.2, 0.8] }), layer: 'teacher' };
    expect(stretchItem(drawn, 3, 3)).toEqual({ ...drawn, width: 6, points: [0, 0, 30, 30] });
  });
});
