/**
 * Shared touch state between the viewer (pinch, pan, swipe) and the
 * annotation layer (drawing), so a two-finger pinch can cancel a stroke and a
 * resting palm is ignored while a stylus is in use.
 *
 * Who may change the ink is decided in AnnotationLayer: with the "stylus only"
 * setting on (the default), touch input never adds, moves or erases a marking.
 */
const listeners = new Set<() => void>();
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

/** In scrolling layout a page turn becomes "scroll a screen"; the scrolling view listens for it. */
const scrollListeners = new Set<(dir: 1 | -1) => void>();
export const scrollBus = {
  emit(dir: 1 | -1) {
    scrollListeners.forEach((l) => l(dir));
  },
  on(listener: (dir: 1 | -1) => void) {
    scrollListeners.add(listener);
    return () => void scrollListeners.delete(listener);
  },
};
