import type { PointerEvent as ReactPointerEvent } from 'react';

interface ReorderOptions {
  /** The element that moves. */
  item: HTMLElement;
  /** Selector for all the movable siblings inside `container`, the dragged one included. */
  selector: string;
  container: HTMLElement;
  /**
   * A row (`x`), a column (`y`), or a grid that wraps into rows (`grid`). In a
   * grid the item follows the pointer freely, and the container scrolls when
   * the pointer nears its top or bottom edge.
   */
  axis: 'x' | 'y' | 'grid';
  /**
   * Wait for a press-and-hold before a finger starts dragging, so a swipe can
   * still scroll the container. A mouse always starts after a small movement.
   */
  holdForTouch?: boolean;
  onDrop(from: number, to: number): void;
}

const HOLD_MS = 320;
const SLOP = 6;
/** A finger wobbles while it presses; it may drift this far during the hold before it counts as a scroll. */
const HOLD_SLOP = 10;
/** How close to a grid's top or bottom edge the pointer must be to scroll it, and its fastest speed in pixels a frame. */
const SCROLL_EDGE = 64;
const SCROLL_SPEED = 18;

/**
 * For a container whose items a finger drags after a hold: stop the container
 * scrolling once a drag has begun. Call when the container mounts.
 *
 * The listener has to be there before the finger lands. A browser decides when
 * a touch starts whether it may have to wait for touchmove listeners; one added
 * part way through the touch can be ignored, and then the container scrolls and
 * the drag is cancelled.
 */
export function guardScroll(container: HTMLElement) {
  const block = (e: TouchEvent) => {
    if (container.classList.contains('is-reordering') && e.cancelable) e.preventDefault();
  };
  container.addEventListener('touchmove', block, { passive: false });
  return () => container.removeEventListener('touchmove', block);
}

/**
 * Drag an item to a new place among its siblings. Call from onPointerDown.
 * The siblings slide out of the way while dragging; nothing is reordered in
 * the document until the drop, when `onDrop` is told the old and new index.
 */
export function startReorder(e: ReactPointerEvent, options: ReorderOptions) {
  if (e.button !== 0 || !e.isPrimary) return;
  const { item, container, selector, axis, onDrop } = options;
  const grid = axis === 'grid';
  const pointerId = e.pointerId;
  const startX = e.clientX;
  const startY = e.clientY;
  let lastX = startX;
  let lastY = startY;
  const wait = !!options.holdForTouch && e.pointerType !== 'mouse';
  let dragging = false;
  let items: HTMLElement[] = [];
  let rects: DOMRect[] = [];
  let from = -1;
  let to = -1;
  let step = 0;
  let min = 0;
  let max = 0;
  // In a grid: the box the dragged item may move within, and the scroll position when the drag began.
  let bounds = { left: 0, top: 0, right: 0, bottom: 0 };
  let scroll0 = 0;
  let frame = 0;

  const lo = (r: DOMRect) => (axis === 'x' ? r.left : r.top);
  const hi = (r: DOMRect) => (axis === 'x' ? r.right : r.bottom);
  const along = (x: number, y: number) => (axis === 'x' ? x : y);
  const shift = (el: HTMLElement, by: number) => {
    el.style.transform = by ? `translate${axis === 'x' ? 'X' : 'Y'}(${by}px)` : '';
  };
  const place = (el: HTMLElement, x: number, y: number) => {
    el.style.transform = x || y ? `translate(${x}px, ${y}px)` : '';
  };
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

  const begin = () => {
    items = [...container.querySelectorAll<HTMLElement>(selector)];
    from = to = items.indexOf(item);
    if (from < 0 || items.length < 2) return cleanup();
    rects = items.map((el) => el.getBoundingClientRect());
    if (grid) {
      scroll0 = container.scrollTop;
      bounds = {
        left: Math.min(...rects.map((r) => r.left)),
        top: Math.min(...rects.map((r) => r.top)),
        right: Math.max(...rects.map((r) => r.right)),
        bottom: Math.max(...rects.map((r) => r.bottom)),
      };
      container.addEventListener('scroll', update);
      frame = requestAnimationFrame(autoScroll);
    } else {
      // How far the neighbours move: the dragged item's size plus the gap between items.
      const neighbour = from + 1 < items.length ? lo(rects[from + 1]) - hi(rects[from]) : lo(rects[from]) - hi(rects[from - 1]);
      step = hi(rects[from]) - lo(rects[from]) + neighbour;
      min = lo(rects[0]) - lo(rects[from]);
      max = hi(rects[rects.length - 1]) - hi(rects[from]);
    }
    dragging = true;
    // A buzz, where the device has one, says the hold worked and the item can be dragged.
    if (wait) navigator.vibrate?.(12);
    item.classList.add('is-dragging');
    container.classList.add('is-reordering');
    try {
      item.setPointerCapture(pointerId);
    } catch {
      // The pointer is already gone; the drag ends on the next event.
    }
  };

  const holdTimer = wait ? window.setTimeout(begin, HOLD_MS) : 0;

  function update() {
    if (!dragging) return;
    if (grid) return updateGrid();
    const by = clamp(along(lastX - startX, lastY - startY), min, max);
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
  }

  function updateGrid() {
    // Positions are measured from where the items were when the drag began, so add how far the grid has scrolled since.
    const r = rects[from];
    const x = clamp(lastX - startX, bounds.left - r.left, bounds.right - r.right);
    const y = clamp(lastY - startY + container.scrollTop - scroll0, bounds.top - r.top, bounds.bottom - r.bottom);
    place(item, x, y);
    // The dragged item takes the slot whose middle is nearest its own middle.
    const cx = (r.left + r.right) / 2 + x;
    const cy = (r.top + r.bottom) / 2 + y;
    let best = Infinity;
    rects.forEach((s, i) => {
      const d = ((s.left + s.right) / 2 - cx) ** 2 + ((s.top + s.bottom) / 2 - cy) ** 2;
      if (d < best) {
        best = d;
        to = i;
      }
    });
    // The items in between each slide one slot along to fill the gap.
    items.forEach((el, i) => {
      if (i === from) return;
      const j = from < to && i > from && i <= to ? i - 1 : to < from && i >= to && i < from ? i + 1 : i;
      place(el, rects[j].left - rects[i].left, rects[j].top - rects[i].top);
    });
  }

  function autoScroll() {
    frame = 0;
    if (!dragging) return;
    const box = container.getBoundingClientRect();
    const edge = Math.min(SCROLL_EDGE, box.height / 4);
    const depth = lastY < box.top + edge ? lastY - (box.top + edge) : lastY > box.bottom - edge ? lastY - (box.bottom - edge) : 0;
    // Faster the deeper into the edge the pointer goes; the scroll event moves the items.
    if (depth) container.scrollTop += Math.round(clamp(depth / edge, -1.5, 1.5) * SCROLL_SPEED);
    frame = requestAnimationFrame(autoScroll);
  }

  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    lastX = ev.clientX;
    lastY = ev.clientY;
    if (!dragging) {
      const dx = lastX - startX;
      const dy = lastY - startY;
      const moved = grid ? Math.hypot(dx, dy) : Math.abs(along(dx, dy));
      if (wait) {
        // Moving before the hold is up is a scroll or a swipe, not a drag.
        if (Math.abs(dx) > HOLD_SLOP || Math.abs(dy) > HOLD_SLOP) cleanup();
        return;
      }
      if (moved < SLOP) return;
      begin();
      if (!dragging) return;
    }
    update();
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
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    container.removeEventListener('scroll', update);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('contextmenu', noMenu, true);
    items.forEach((el) => (el.style.transform = ''));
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
