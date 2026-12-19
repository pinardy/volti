import type { PointerEvent as ReactPointerEvent } from 'react';

interface ReorderOptions {
  /** The element that moves. */
  item: HTMLElement;
  /** Selector for all the movable siblings inside `container`, the dragged one included. */
  selector: string;
  container: HTMLElement;
  axis: 'x' | 'y';
  /**
   * Wait for a press-and-hold before a finger starts dragging, so a swipe can
   * still scroll the container. A mouse always starts after a small movement.
   */
  holdForTouch?: boolean;
  onDrop(from: number, to: number): void;
}

const HOLD_MS = 320;
const SLOP = 6;

/**
 * Drag an item to a new place among its siblings. Call from onPointerDown.
 * The siblings slide out of the way while dragging; nothing is reordered in
 * the document until the drop, when `onDrop` is told the old and new index.
 */
export function startReorder(e: ReactPointerEvent, options: ReorderOptions) {
  if (e.button !== 0 || !e.isPrimary) return;
  const { item, container, selector, axis, onDrop } = options;
  const pointerId = e.pointerId;
  const start = axis === 'x' ? e.clientX : e.clientY;
  const cross = axis === 'x' ? e.clientY : e.clientX;
  const wait = !!options.holdForTouch && e.pointerType !== 'mouse';
  let dragging = false;
  let items: HTMLElement[] = [];
  let rects: DOMRect[] = [];
  let from = -1;
  let to = -1;
  let step = 0;
  let min = 0;
  let max = 0;

  const lo = (r: DOMRect) => (axis === 'x' ? r.left : r.top);
  const hi = (r: DOMRect) => (axis === 'x' ? r.right : r.bottom);
  const shift = (el: HTMLElement, by: number) => {
    el.style.transform = by ? `translate${axis === 'x' ? 'X' : 'Y'}(${by}px)` : '';
  };

  const begin = () => {
    items = [...container.querySelectorAll<HTMLElement>(selector)];
    from = to = items.indexOf(item);
    if (from < 0 || items.length < 2) return cleanup();
    rects = items.map((el) => el.getBoundingClientRect());
    // How far the neighbours move: the dragged item's size plus the gap between items.
    const neighbour = from + 1 < items.length ? lo(rects[from + 1]) - hi(rects[from]) : lo(rects[from]) - hi(rects[from - 1]);
    step = hi(rects[from]) - lo(rects[from]) + neighbour;
    min = lo(rects[0]) - lo(rects[from]);
    max = hi(rects[rects.length - 1]) - hi(rects[from]);
    dragging = true;
    item.classList.add('is-dragging');
    container.classList.add('is-reordering');
    try {
      item.setPointerCapture(pointerId);
    } catch {
      // The pointer is already gone; the drag ends on the next event.
    }
  };

  const holdTimer = wait ? window.setTimeout(begin, HOLD_MS) : 0;

  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    const delta = (axis === 'x' ? ev.clientX : ev.clientY) - start;
    if (!dragging) {
      const off = Math.abs((axis === 'x' ? ev.clientY : ev.clientX) - cross);
      if (wait) {
        // Moving before the hold is up is a scroll or a swipe, not a drag.
        if (Math.abs(delta) > SLOP || off > SLOP) cleanup();
        return;
      }
      if (Math.abs(delta) < SLOP) return;
      begin();
      if (!dragging) return;
    }
    const by = Math.max(min, Math.min(max, delta));
    shift(item, by);
    // A neighbour gives way once the dragged item's leading edge passes its middle.
    const head = lo(rects[from]) + by;
    const tail = hi(rects[from]) + by;
    to = from;
    items.forEach((el, i) => {
      if (i === from) return;
      const mid = (lo(rects[i]) + hi(rects[i])) / 2;
      if (i < from && head < mid) {
        shift(el, step);
        to = Math.min(to, i);
      } else if (i > from && tail > mid) {
        shift(el, -step);
        to = Math.max(to, i);
      } else shift(el, 0);
    });
  };

  // A finger that starts dragging after a hold must not also scroll the container.
  const onTouchMove = (ev: TouchEvent) => {
    if (dragging && ev.cancelable) ev.preventDefault();
  };
  const noMenu = (ev: Event) => ev.preventDefault();
  const swallowClick = (ev: Event) => {
    ev.stopPropagation();
    ev.preventDefault();
  };

  function cleanup() {
    window.clearTimeout(holdTimer);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('contextmenu', noMenu, true);
    items.forEach((el) => shift(el, 0));
    item.classList.remove('is-dragging');
    container.classList.remove('is-reordering');
    dragging = false;
  }

  function onUp(ev: PointerEvent) {
    if (ev.pointerId !== pointerId) return;
    const moved = dragging && to !== from;
    if (dragging) {
      // The release also counts as a click on the item; that click must not open it.
      window.addEventListener('click', swallowClick, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener('click', swallowClick, true), 50);
    }
    const [a, b] = [from, to];
    cleanup();
    if (moved) onDrop(a, b);
  }

  function onCancel(ev: PointerEvent) {
    if (ev.pointerId === pointerId) cleanup();
  }

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('contextmenu', noMenu, true);
}
