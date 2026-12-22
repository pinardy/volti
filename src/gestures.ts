/**
 * Shared touch state between the viewer (pinch, pan, swipe) and the
 * annotation layer (drawing), so a two-finger pinch can cancel a stroke and a
 * resting palm is ignored while a stylus is in use.
 *
 * Who may change the ink is decided in components/annotation/pointer.ts: with the "stylus only"
 * setting on (the default), touch input never adds, moves or erases a marking.
 */
const listeners = new Set<() => void>();
/** A deliberate tap is over sooner than this, and its contact is no wider than this (a palm is several times a fingertip). */
const FINGERTIP_MS = 350;
const FINGERTIP_PX = 80;
const penListeners = new Set<() => void>();

export const gestures = {
  pinching: false,
  /** Pointer-up events the annotation layer already used as a tap. */
  consumed: new WeakSet<Event>(),
  lastPenAt: -Infinity,
  lastPinchAt: -Infinity,
  /** True for a touch that lands while (or just after) a stylus is drawing. */
  isPalm(pointerType: string) {
    return pointerType === 'touch' && performance.now() - this.lastPenAt < 600;
  },
  /**
   * While annotating with a stylus, a finger may still tap a page edge to turn the page. A resting
   * palm must not: it lands beside a working pen, stays down, or touches with far more than a fingertip.
   */
  isFingertip(contact: number, heldMs: number) {
    return !this.isPalm('touch') && heldMs < FINGERTIP_MS && contact <= FINGERTIP_PX;
  },
  /** The stylus touched down: drop whatever the resting hand was doing. */
  penDown() {
    this.lastPenAt = performance.now();
    this.pinching = false;
    penListeners.forEach((listener) => listener());
  },
  onPenDown(listener: () => void) {
    penListeners.add(listener);
    return () => void penListeners.delete(listener);
  },
  cancelDrawing() {
    listeners.forEach((listener) => listener());
  },
  onCancelDrawing(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

/**
 * True where a bar that floats over the page sits, shown or hidden. A tap there cannot bring the bar
 * up at once: the bar would slide in under the finger and take the second tap of a double tap.
 */
export function underBars(clientY: number) {
  return [...document.querySelectorAll('.bars-over .topbar, .bars-over .bottombar')].some((bar) => {
    const rect = bar.getBoundingClientRect();
    return clientY >= rect.top && clientY <= rect.bottom;
  });
}

/** In scrolling layout a page turn becomes "scroll a screen"; the scrolling view listens for it. */
const scrollListeners = new Set<(dir: 1 | -1, held?: boolean) => void>();
export const scrollBus = {
  emit(dir: 1 | -1, held?: boolean) {
    scrollListeners.forEach((l) => l(dir, held));
  },
  on(listener: (dir: 1 | -1, held?: boolean) => void) {
    scrollListeners.add(listener);
    return () => void scrollListeners.delete(listener);
  },
};
