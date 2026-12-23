import type { PointerEvent as ReactPointerEvent } from 'react';
import { inkOutline, pathD, polygonD, polylineD, recogniseShape, stretchShape } from '../../geometry';
import { gestureKnown, moment } from '../../hints';
import { HIGHLIGHT_WIDTHS, PAPER_WHITE, PEN_WIDTHS, WHITEOUT_WIDTHS, useStore } from '../../store';
import { uid, type StrokeItem } from '../../types';
import { isWhiteout, topmostAt } from '../../whiteout';
import type { AnnotationContext, DrawTool, GestureOf, ScreenPoint } from './context';
import { commit, round, tag, toPage } from './page';
import { noteAt, openNote, openTempo, tempoAt } from './targets';

/** Holding the pen still this long at the end of a line, arrow, box or circle makes it a clean one. */
const HOLD_MS = 600;
/** Holding the pen still this long on a marking, before drawing anything, picks it up to move it. */
const GRAB_MS = 450;

export const startDraw = (ctx: AnnotationContext, tool: DrawTool, e: ScreenPoint & { pointerId: number; pointerType: string; pressure: number }): GestureOf<'draw'> => {
  const s = useStore.getState();
  const p = toPage(ctx, e);
  // Only the pen follows how hard the stylus presses: a highlight or a strip of white-out is as wide all along.
  const pressured = tool === 'pen' && e.pointerType === 'pen';
  const width = tool === 'highlighter' ? HIGHLIGHT_WIDTHS[s.sizes.highlighter] : tool === 'whiteout' ? WHITEOUT_WIDTHS[s.sizes.whiteout] : PEN_WIDTHS[s.sizes.pen];
  ctx.setLive({
    tool,
    color: tool === 'highlighter' ? s.highlightColor : tool === 'whiteout' ? PAPER_WHITE : s.inkColor,
    width,
    // White-out that let the print show through would cover nothing.
    opacity: tool === 'whiteout' ? 1 : s.opacities[tool],
    filled: pressured,
    d: '',
  });
  return { kind: 'draw', tool, pointerId: e.pointerId, points: [p.x, p.y], pressure: pressured ? [Math.max(0.05, e.pressure || 0.5)] : null, width, still: { x: e.clientX, y: e.clientY }, snap: null };
};

/** The clean shape a stroke was meant to be. White-out is ruled straight, but never made an arrow, a box or a ring: those would cover nothing. */
const meant = (g: GestureOf<'draw'>, perPx: number) => {
  const shape = recogniseShape(g.points, perPx);
  return shape && (g.tool !== 'whiteout' || shape.kind === 'line') ? shape : null;
};

/**
 * Draw a line, an arrow, a box or a circle, hold still, and it becomes a clean one without changing tool.
 * Only a stroke that is clearly one of these, so a slur or a letter is left as drawn. From then on the
 * pen moves the end of the line or arrow, or sizes the box or circle, until it lifts.
 */
const tidy = ({ gesture, svgRef, pt, setLive }: AnnotationContext, g: GestureOf<'draw'>) => {
  if (gesture.current !== g || g.snap || !svgRef.current) return;
  const shape = meant(g, pt.w / svgRef.current.getBoundingClientRect().width);
  if (!shape) return;
  const x = g.points[g.points.length - 2];
  const y = g.points[g.points.length - 1];
  g.snap = { shape, x, y };
  g.pressure = null;
  g.points = stretchShape(shape, x, y, x, y);
  setLive((now) => now && { ...now, filled: false, d: polylineD(g.points) });
};

/**
 * Press and hold on a marking with the pen or highlighter, and it is picked up: drag it where it
 * belongs and lift, without going to Select and back. Only a pen that has not drawn anything yet,
 * so a slow start to a stroke over existing ink still draws.
 *
 * White-out is there to be written on, so a pen that rests on it does not pick it up. The white-out tool does.
 */
const grab = ({ scoreId, page, pt, gesture, svgRef, itemsRef, holdTimer, setLive }: AnnotationContext, g: GestureOf<'draw'>) => {
  if (gesture.current !== g || g.snap || !svgRef.current) return;
  const perPx = pt.w / svgRef.current.getBoundingClientRect().width;
  const [x0, y0] = g.points;
  for (let i = 2; i < g.points.length; i += 2) if (Math.hypot(g.points[i] - x0, g.points[i + 1] - y0) > 4 * perPx) return;
  const hit = topmostAt(itemsRef.current, x0, y0, 6 * perPx, (item) => g.tool === 'whiteout' || !isWhiteout(item));
  if (!hit) return;
  window.clearTimeout(holdTimer.current);
  setLive(null);
  useStore.getState().setSelection({ scoreId, page, ids: [hit.id] });
  gesture.current = { kind: 'move', pointerId: g.pointerId, ids: [hit.id], x0, y0, dx: 0, dy: 0, grabbed: true };
};

export const grabWhenHeld = (ctx: AnnotationContext, g: GestureOf<'draw'>) => {
  window.clearTimeout(ctx.grabTimer.current);
  ctx.grabTimer.current = window.setTimeout(() => grab(ctx, g), GRAB_MS);
};

// The line being drawn is redrawn once a frame, however many times the stylus reports in between:
// working out its outline again for every report would be several times the work for nothing more on screen.
const paintLive = ({ gesture, liveFrame, liveRef }: AnnotationContext) => {
  liveFrame.current = 0;
  const g = gesture.current;
  if (g?.kind !== 'draw') return;
  liveRef.current?.setAttribute('d', g.snap ? polylineD(g.points) : g.pressure ? polygonD(inkOutline(g.points, g.pressure, g.width)) : pathD(g.points));
};

export const moveDraw = (ctx: AnnotationContext, g: GestureOf<'draw'>, e: ReactPointerEvent<SVGSVGElement>) => {
  const { svgRef, pt, holdTimer, liveFrame } = ctx;
  const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
  // Measure the page once for all of them.
  const rect = svgRef.current!.getBoundingClientRect();
  const kx = pt.w / rect.width;
  const ky = pt.h / rect.height;
  if (g.snap) {
    g.points = stretchShape(g.snap.shape, g.snap.x, g.snap.y, (e.clientX - rect.left) * kx, (e.clientY - rect.top) * ky);
  } else {
    for (const ev of events.length ? events : [e.nativeEvent]) {
      const x = (ev.clientX - rect.left) * kx;
      const y = (ev.clientY - rect.top) * ky;
      const n = g.points.length;
      if (Math.hypot(x - g.points[n - 2], y - g.points[n - 1]) > 0.35) {
        g.points.push(x, y);
        g.pressure?.push(Math.max(0.05, ev.pressure || 0.5));
      }
    }
    // Resting is staying within a few pixels: a held stylus never keeps perfectly still.
    if (Math.hypot(e.clientX - g.still.x, e.clientY - g.still.y) > 3) {
      g.still = { x: e.clientX, y: e.clientY };
      window.clearTimeout(holdTimer.current);
      holdTimer.current = window.setTimeout(() => tidy(ctx, g), HOLD_MS);
    }
  }
  liveFrame.current ||= requestAnimationFrame(() => paintLive(ctx));
};

/** Save a finished pen, highlighter or white-out stroke. */
export const saveStroke = (ctx: AnnotationContext, g: GestureOf<'draw'>) => {
  const { live, itemsRef } = ctx;
  if (!live) return;
  const stroke: StrokeItem = tag(ctx, { id: uid(), type: 'stroke', tool: live.tool, color: live.color, width: live.width, points: g.points.map(round), ...(g.snap ? { straight: true } : {}), ...(live.opacity < 1 ? { opacity: live.opacity } : {}) });
  // Keep pressure only when it actually varied (some styluses report a constant value).
  if (g.pressure && Math.max(...g.pressure) - Math.min(...g.pressure) > 0.04) stroke.pressure = g.pressure.map(round);
  commit(ctx, [...itemsRef.current, stroke]);
};

export const finishDraw = (ctx: AnnotationContext, g: GestureOf<'draw'>, e: ScreenPoint) => {
  // A tap on a note reads it, also with the pen in hand: nobody means to leave a dot on it. Nor on a tempo mark, which is set instead.
  const p = toPage(ctx, e);
  const still = g.points.every((n, i) => Math.abs(n - g.points[i % 2]) < 4 * p.perPx);
  const note = still ? noteAt(ctx, p) : undefined;
  const tempo = still && !note ? tempoAt(ctx, p) : undefined;
  if (note) openNote(ctx, p, note.id);
  else if (tempo) openTempo(ctx, p, tempo);
  else {
    saveStroke(ctx, g);
    if (g.snap) gestureKnown('straighten');
    else if (meant(g, p.perPx)) moment('roughShape');
  }
};
