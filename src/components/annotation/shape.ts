import { polylineD, shapePoints } from '../../geometry';
import { PEN_WIDTHS, useStore } from '../../store';
import { uid, type StrokeItem } from '../../types';
import type { AnnotationContext, GestureOf, Spot } from './context';
import { commit, round, tag } from './page';

export const startShape = (p: Spot, pointerId: number): GestureOf<'shape'> => ({ kind: 'shape', pointerId, x0: p.x, y0: p.y, points: [] });

export const moveShape = ({ setOverlay }: AnnotationContext, g: GestureOf<'shape'>, p: Spot) => {
  const s = useStore.getState();
  g.points = shapePoints(s.shapeKind, g.x0, g.y0, p.x, p.y);
  setOverlay({ kind: 'shape', d: polylineD(g.points), color: s.inkColor, width: PEN_WIDTHS[s.sizes.shape], opacity: s.opacities.shape });
};

export const finishShape = (ctx: AnnotationContext, g: GestureOf<'shape'>) => {
  const s = useStore.getState();
  const current = ctx.itemsRef.current;
  if (g.points.length >= 4 && Math.hypot(g.points[2] - g.points[0], g.points[3] - g.points[1]) + Math.abs(g.points[g.points.length - 1] - g.points[1]) > 2) {
    const stroke: StrokeItem = tag(ctx, { id: uid(), type: 'stroke', tool: 'pen', color: s.inkColor, width: PEN_WIDTHS[s.sizes.shape], points: g.points.map(round), straight: true, ...(s.opacities.shape < 1 ? { opacity: s.opacities.shape } : {}) });
    commit(ctx, [...current, stroke]);
  }
};
