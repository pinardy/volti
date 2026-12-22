import { eraseFromStroke, hits } from '../../geometry';
import { ERASER_RADII, useStore } from '../../store';
import { uid, type Item } from '../../types';
import type { AnnotationContext, Gesture, GestureOf, ScreenPoint } from './context';
import { commit, toPage } from './page';
import { linkAt } from './targets';

/** True when the stylus side button is held, or the stylus is turned over to its eraser end. */
export const penEraserButton = (e: { pointerType: string; buttons: number }) => e.pointerType === 'pen' && (e.buttons & 2 || e.buttons & 32) !== 0;

/** Show the eraser as active in the toolbar while the stylus side button is held. */
export const syncPenErasing = (held: boolean) => {
  if (useStore.getState().penErasing !== held) useStore.setState({ penErasing: held });
};

export const startErase = (ctx: AnnotationContext, e: ScreenPoint & { pointerId: number }, byButton: boolean): Gesture => {
  const { itemsRef } = ctx;
  const g: Gesture = { kind: 'erase', pointerId: e.pointerId, part: useStore.getState().eraserMode === 'part', from: itemsRef.current, working: itemsRef.current, changed: false, byButton };
  eraseAt(ctx, g, e);
  return g;
};

export const eraseAt = (ctx: AnnotationContext, g: GestureOf<'erase'>, e: ScreenPoint) => {
  const p = toPage(ctx, e);
  const reach = ERASER_RADII[useStore.getState().sizes.eraser];
  const radius = (g.part ? (reach * 2) / 3 : reach) * p.perPx;
  ctx.setReach({ x: p.x, y: p.y, r: radius });
  const next: Item[] = [];
  let changed = false;
  for (const item of g.working) {
    if (g.part && item.type === 'stroke') {
      const pieces = eraseFromStroke(item, p.x, p.y, radius, uid);
      if (pieces) {
        next.push(...pieces);
        changed = true;
      } else next.push(item);
    } else if (hits(item, p.x, p.y, radius)) changed = true;
    else next.push(item);
  }
  if (changed) {
    g.working = next;
    g.changed = true;
    ctx.setWorking(next);
  }
  const link = linkAt(ctx, p);
  if (link) useStore.getState().removeLink(ctx.scoreId, link.id);
};

export const finishErase = (ctx: AnnotationContext, g: GestureOf<'erase'>) => {
  if (g.changed) commit(ctx, g.working, g.from);
};
