import { hits, itemsInLasso, polylineD, unionBounds } from '../../geometry';
import { gestureKnown, moment } from '../../hints';
import { moveItem, scaleItem, useStore } from '../../store';
import { topmostAt } from '../../whiteout';
import type { AnnotationContext, Gesture, GestureOf, Spot } from './context';
import { commit } from './page';

const selectedBox = ({ scoreId, page, itemsRef }: AnnotationContext) => {
  const sel = useStore.getState().selection;
  if (!sel || sel.scoreId !== scoreId || sel.page !== page) return null;
  return unionBounds(itemsRef.current.filter((i) => sel.ids.includes(i.id)));
};

export const startSelect = (ctx: AnnotationContext, p: Spot, pointerId: number): Gesture => {
  const { scoreId, page, itemsRef } = ctx;
  const s = useStore.getState();
  const box = selectedBox(ctx);
  const sel = s.selection!;
  const handle = 14 * p.perPx;
  if (box && Math.hypot(p.x - box.x1, p.y - box.y1) <= handle) {
    return { kind: 'scale', pointerId, ids: sel.ids, box, k: 1 };
  }
  if (box && p.x >= box.x0 - handle / 2 && p.x <= box.x1 + handle / 2 && p.y >= box.y0 - handle / 2 && p.y <= box.y1 + handle / 2) {
    return { kind: 'move', pointerId, ids: sel.ids, x0: p.x, y0: p.y, dx: 0, dy: 0 };
  }
  const hit = topmostAt(itemsRef.current, p.x, p.y, 4 * p.perPx);
  if (hit) {
    // Pressing on a marking and dragging moves it straight away.
    s.setSelection({ scoreId, page, ids: [hit.id] });
    return { kind: 'move', pointerId, ids: [hit.id], x0: p.x, y0: p.y, dx: 0, dy: 0 };
  }
  return { kind: 'lasso', pointerId, points: [p.x, p.y] };
};

/** Text, stamps, notes and tempo marks can be dragged with their own tool. */
export const startDragOwn = ({ itemsRef }: AnnotationContext, tool: 'text' | 'stamp' | 'note' | 'tempo', p: Spot, pointerId: number): GestureOf<'move'> | null => {
  const hit = [...itemsRef.current].reverse().find((item) => item.type === tool && hits(item, p.x, p.y, 6 * p.perPx));
  return hit ? { kind: 'move', pointerId, ids: [hit.id], x0: p.x, y0: p.y, dx: 0, dy: 0 } : null;
};

export const moveLasso = ({ press, setOverlay }: AnnotationContext, g: GestureOf<'lasso'>, p: Spot) => {
  const n = g.points.length;
  if (Math.hypot(p.x - g.points[n - 2], p.y - g.points[n - 1]) > 1.5 * p.perPx) g.points.push(p.x, p.y);
  if (g.points.length > 4) press.current = null;
  setOverlay({ kind: 'lasso', d: polylineD(g.points) + 'Z' });
};

export const finishLasso = ({ scoreId, page, itemsRef }: AnnotationContext, g: GestureOf<'lasso'>) => {
  const caught = itemsInLasso(itemsRef.current, g.points);
  useStore.getState().setSelection(caught.length ? { scoreId, page, ids: caught.map((i) => i.id) } : null);
};

export const moveMove = ({ press, setTransform }: AnnotationContext, g: GestureOf<'move'>, p: Spot) => {
  g.dx = p.x - g.x0;
  g.dy = p.y - g.y0;
  if (Math.hypot(g.dx, g.dy) > 3 * p.perPx) press.current = null;
  setTransform({ ids: g.ids, dx: g.dx, dy: g.dy, k: 1 });
};

export const finishMove = (ctx: AnnotationContext, g: GestureOf<'move'>) => {
  if (g.dx || g.dy) {
    commit(ctx, ctx.itemsRef.current.map((item) => (g.ids.includes(item.id) ? moveItem(item, g.dx, g.dy) : item)));
    if (g.grabbed) gestureKnown('grab');
    else if (useStore.getState().tool === 'select') moment('selectMove');
  }
  // Picked up with the pen: put down and let go, ready to draw again.
  if (g.grabbed) useStore.getState().setSelection(null);
};

export const moveScale = ({ setTransform }: AnnotationContext, g: GestureOf<'scale'>, p: Spot) => {
  const { box } = g;
  const diag = Math.hypot(box.x1 - box.x0, box.y1 - box.y0) || 1;
  g.k = Math.max(0.2, Math.min(6, Math.hypot(p.x - box.x0, p.y - box.y0) / diag));
  setTransform({ ids: g.ids, dx: 0, dy: 0, k: g.k, box });
};

export const finishScale = (ctx: AnnotationContext, g: GestureOf<'scale'>) => {
  if (g.k !== 1) commit(ctx, ctx.itemsRef.current.map((item) => (g.ids.includes(item.id) ? scaleItem(item, g.k, g.box.x0, g.box.y0) : item)));
};
