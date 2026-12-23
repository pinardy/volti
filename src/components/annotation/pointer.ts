import type { PointerEvent as ReactPointerEvent } from 'react';
import { hits } from '../../geometry';
import { gestures } from '../../gestures';
import { useStore } from '../../store';
import { finishBox, moveBox, startBox } from './boxes';
import { isDrawTool, type AnnotationContext, type Gesture } from './context';
import { finishDraw, grabWhenHeld, moveDraw, saveStroke, startDraw } from './draw';
import { eraseAt, finishErase, penEraserButton, startErase, syncPenErasing } from './erase';
import { toPage } from './page';
import { finishLasso, finishMove, finishScale, moveLasso, moveMove, moveScale, startDragOwn, startSelect } from './select';
import { finishShape, moveShape, startShape } from './shape';
import { hasStylus } from './stylus';
import { handleTap } from './tap';
import { flagAt, holdToFlag, linkAt, noteAt, tempoAt } from './targets';

/*
 * Which pointer gets to do what. The rules are here and in the order they apply: the pen beats a finger, a palm
 * does nothing, a pinch ends the gesture, the side button erases. What each tool does is in its own file.
 */

type LayerPointerEvent = ReactPointerEvent<SVGSVGElement>;

const resetLive = ({ setLive, setWorking, setOverlay, setReach, setTransform }: AnnotationContext) => {
  setLive(null);
  setWorking(null);
  setOverlay(null);
  setReach(null);
  setTransform(null);
};

export const dropGesture = (ctx: AnnotationContext) => {
  const { gesture, svgRef } = ctx;
  const g = gesture.current;
  if (!g) return;
  try {
    svgRef.current?.releasePointerCapture(g.pointerId);
  } catch {
    /* already released */
  }
  gesture.current = null;
  resetLive(ctx);
};

export const onPointerDown = (ctx: AnnotationContext, e: LayerPointerEvent) => {
  const { gesture, press, closingEditor, blockedTouch, editor } = ctx;
  ctx.setHovering(false);
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  let s = useStore.getState();
  // A stylus on the page starts marking it straight away. Jump links and notes still open with a tap, and a tempo mark still plays.
  if (e.pointerType === 'pen' && !s.annotating && s.settings.penStarts && !s.locked && !s.pendingLink && !linkAt(ctx, toPage(ctx, e)) && !noteAt(ctx, toPage(ctx, e)) && !flagAt(ctx, toPage(ctx, e)) && !tempoAt(ctx, toPage(ctx, e))) {
    s.startQuickInk();
    s = useStore.getState();
  }
  if (e.pointerType === 'pen' && s.annotating) {
    // The stylus always wins: drop a stroke a finger had started, and whatever the resting hand was doing.
    dropGesture(ctx);
    gestures.penDown();
    s.dropStylusHint();
  }
  if (gesture.current) return;
  closingEditor.current = editor !== null;
  if (e.pointerType === 'touch' && s.annotating && s.settings.stylusOnly) {
    // Stylus-only: a finger or palm never reaches the ink. The viewer still gets the touch for zooming and swiping.
    blockedTouch.current = { pointerId: e.pointerId, size: Math.max(e.width, e.height) };
    return;
  }
  press.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now() };
  if (!s.annotating && !s.pendingLink && !s.locked && e.pointerType !== 'pen' && !gestures.isPalm(e.pointerType)) holdToFlag(ctx, e);
  if (!s.annotating || s.pendingLink) return;
  if (gestures.pinching) return;
  if (gestures.isPalm(e.pointerType)) {
    press.current = null;
    return;
  }
  const p = toPage(ctx, e);
  let started: Gesture | null = null;
  const byButton = penEraserButton(e);
  if (e.pointerType === 'pen') syncPenErasing(byButton);
  const tool = byButton ? 'eraser' : s.tool;

  if (isDrawTool(tool)) {
    const draw = startDraw(ctx, tool, e);
    started = draw;
    grabWhenHeld(ctx, draw);
  } else if (tool === 'eraser') {
    started = startErase(ctx, e, byButton);
  } else if (tool === 'shape') {
    started = startShape(p, e.pointerId);
  } else if (tool === 'snip' || tool === 'cut' || tool === 'carry') {
    started = startBox(tool, p, e.pointerId);
  } else if (tool === 'select') {
    started = startSelect(ctx, p, e.pointerId);
  } else if (tool === 'text' || tool === 'stamp' || tool === 'note' || tool === 'tempo') {
    started = startDragOwn(ctx, tool, p, e.pointerId);
  }

  if (started) {
    gesture.current = started;
    if (started.kind !== 'move' && started.kind !== 'lasso') press.current = null;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
  }
};

const hover = (ctx: AnnotationContext, e: LayerPointerEvent) => {
  const { gesture, itemsRef, hoverAt, hoverRef, setHovering, editor } = ctx;
  const s = useStore.getState();
  const ready = !s.pendingLink && !s.locked && !editor && !s.tempoEdit && (s.annotating || (e.pointerType === 'pen' && s.settings.penStarts));
  const erasing = penEraserButton(e);
  if (e.pointerType === 'touch' || (e.buttons !== 0 && !erasing) || gesture.current || !ready) return setHovering(false);
  const p = toPage(ctx, e);
  // Over a marking that would be moved or opened instead, there is nothing to place.
  const taken = !erasing && ((s.tool === 'stamp' && itemsRef.current.some((i) => i.type === 'stamp' && hits(i, p.x, p.y, 6 * p.perPx))) || (s.tool !== 'eraser' && !!noteAt(ctx, p)) || (s.tool === 'tempo' && !!tempoAt(ctx, p)));
  // Moved directly rather than through React: this runs for every report of the stylus. The eraser's reach is in screen pixels.
  hoverAt.current = `translate(${p.x} ${p.y})${erasing || s.tool === 'eraser' ? ` scale(${p.perPx})` : ''}`;
  hoverRef.current?.setAttribute('transform', hoverAt.current);
  setHovering(!taken);
};

export const onPointerMove = (ctx: AnnotationContext, e: LayerPointerEvent) => {
  const { gesture, press, blockedTouch, flagTimer, annotating } = ctx;
  hover(ctx, e);
  const blocked = blockedTouch.current;
  // Read while it is down: a lifting finger no longer reports it.
  if (blocked?.pointerId === e.pointerId) blocked.size = Math.max(blocked.size, e.width, e.height);
  // Also while the pen hovers, so the toolbar shows the eraser as soon as the button is pressed.
  if (e.pointerType === 'pen' && annotating) syncPenErasing(penEraserButton(e));
  const from = press.current;
  if (from?.pointerId === e.pointerId && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) window.clearTimeout(flagTimer.current);
  const g = gesture.current;
  if (!g || g.pointerId !== e.pointerId) return;
  e.stopPropagation();
  if (e.pointerType === 'pen') {
    gestures.lastPenAt = performance.now();
    // Pressing or letting go of the side button mid-stroke switches between drawing and erasing.
    const held = penEraserButton(e);
    if (g.kind === 'draw' && held) {
      saveStroke(ctx, g);
      ctx.setLive(null);
      gesture.current = startErase(ctx, e, true);
      return;
    }
    if (g.kind === 'erase' && g.byButton && !held) {
      const tool = useStore.getState().tool;
      finishErase(ctx, g);
      ctx.setWorking(null);
      ctx.setReach(null);
      gesture.current = isDrawTool(tool) ? startDraw(ctx, tool, e) : startErase(ctx, e, false);
      return;
    }
  }
  if (g.kind === 'draw') return moveDraw(ctx, g, e);
  if (g.kind === 'erase') return eraseAt(ctx, g, e);
  const p = toPage(ctx, e);
  if (g.kind === 'shape') moveShape(ctx, g, p);
  else if (g.kind === 'lasso') moveLasso(ctx, g, p);
  else if (g.kind === 'snip') moveBox(ctx, g, p);
  else if (g.kind === 'move') moveMove(ctx, g, p);
  else if (g.kind === 'scale') moveScale(ctx, g, p);
};

export const onPointerUp = (ctx: AnnotationContext, e: LayerPointerEvent) => {
  const { gesture, press, blockedTouch, flagged, flagTimer } = ctx;
  window.clearTimeout(flagTimer.current);
  if (flagged.current === e.pointerId) {
    // This press dropped a flag: it is not a tap or a swipe as well.
    flagged.current = null;
    gestures.consumed.add(e.nativeEvent);
    return;
  }
  const g = gesture.current;
  const blocked = blockedTouch.current;
  if (blocked?.pointerId === e.pointerId) {
    blockedTouch.current = null;
    // Someone without a stylus would otherwise wonder why nothing happens. A contact wider than a finger is a resting hand.
    const pinched = gestures.pinching || performance.now() - gestures.lastPinchAt < 400;
    if (!pinched && gestures.isFingertip(blocked.size, 0)) void hasStylus().then((has) => !has && useStore.getState().hintStylusOnly());
    return;
  }
  const pressed = press.current;
  press.current = null;
  const isTap =
    !!pressed && pressed.pointerId === e.pointerId && !gestures.pinching && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) <= 10 && performance.now() - pressed.at < 700;
  if (!g) {
    if (isTap && handleTap(ctx, toPage(ctx, e))) gestures.consumed.add(e.nativeEvent);
    return;
  }
  if (g.pointerId !== e.pointerId) return;
  e.stopPropagation();
  gesture.current = null;
  if (e.pointerType === 'pen') gestures.lastPenAt = performance.now();

  if (isTap && (g.kind === 'move' || g.kind === 'lasso')) {
    // A tap with the select, text, stamp, note or tempo tool, not a drag.
    resetLive(ctx);
    handleTap(ctx, toPage(ctx, e));
    return;
  }

  if (g.kind === 'draw') finishDraw(ctx, g, e);
  else if (g.kind === 'erase') finishErase(ctx, g);
  else if (g.kind === 'shape') finishShape(ctx, g);
  else if (g.kind === 'lasso') finishLasso(ctx, g);
  else if (g.kind === 'snip') finishBox(ctx, g);
  else if (g.kind === 'move') finishMove(ctx, g);
  else if (g.kind === 'scale') finishScale(ctx, g);
  resetLive(ctx);
};

export const onPointerCancel = (ctx: AnnotationContext, e: LayerPointerEvent) => {
  const { gesture, press, blockedTouch, flagged, flagTimer } = ctx;
  if (e.pointerType === 'pen') syncPenErasing(false);
  window.clearTimeout(flagTimer.current);
  if (flagged.current === e.pointerId) flagged.current = null;
  press.current = null;
  if (blockedTouch.current?.pointerId === e.pointerId) blockedTouch.current = null;
  if (gesture.current?.pointerId !== e.pointerId) return;
  gesture.current = null;
  resetLive(ctx);
};

export const onPointerLeave = ({ gesture, setHovering }: AnnotationContext, e: LayerPointerEvent) => {
  setHovering(false);
  if (e.pointerType === 'pen' && !gesture.current) syncPenErasing(false);
};
