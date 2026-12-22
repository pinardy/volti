import { useEffect, useRef } from 'react';

/**
 * The Back button, or the swipe that stands for it, closes what was opened last
 * instead of leaving the app: the tools, a panel, a menu. Each open thing has an
 * entry in the browser's history to go back from, and with nothing open Back
 * leaves as it always did.
 */

interface Layer {
  close(): void;
}

/** What is open, the last opened last. */
const layers: Layer[] = [];
const depthOf = (state: unknown) => (state as { volti?: number } | null)?.volti ?? 0;
/** How many of our entries are behind the one history is on. */
let at = 0;
/** A step back of our own is under way, and its popstate is not the person's. */
let moving = false;
let queued = false;
/**
 * An entry added before the person has touched anything is skipped by Chrome's Back button,
 * and their own Back counts as untouched again. So entries wait for a touch.
 */
let touched = false;
let started = false;

function sync() {
  queued = false;
  if (moving) return;
  const want = layers.length;
  if (want > at && touched) while (at < want) history.pushState({ ...(history.state as object | null), volti: ++at }, '');
  else if (want < at) {
    moving = true;
    history.go(want - at);
  }
}

/** Once things have settled: one thing closing as another opens moves nothing. */
function settle() {
  if (queued) return;
  queued = true;
  queueMicrotask(sync);
}

function start() {
  if (started) return;
  started = true;
  // An entry of ours from before a reload has nothing to close any more.
  at = depthOf(history.state);
  window.addEventListener('popstate', (e) => {
    at = depthOf(e.state);
    if (moving) moving = false;
    else {
      touched = false;
      // Words being typed are kept as they are when the field is left, and leaving by Back counts.
      if (document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
      for (const layer of layers.slice(at).reverse()) layer.close();
    }
    settle();
  });
  const touch = (e: Event) => {
    // The events that count as the person's own: a pen or finger going down is not one yet.
    if (e.type === 'pointerdown' && (e as PointerEvent).pointerType !== 'mouse') return;
    if (e.type === 'pointerup' && (e as PointerEvent).pointerType === 'mouse') return;
    touched = true;
    settle();
  };
  for (const type of ['pointerdown', 'pointerup', 'keydown', 'touchend']) window.addEventListener(type, touch, true);
  settle();
}

/** While it is open, Back closes this before anything opened earlier, and before leaving. */
export function useBackCloses(open: boolean, close: () => void) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    start();
    if (!open) return;
    const layer: Layer = { close: () => latest.current() };
    layers.push(layer);
    settle();
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      settle();
    };
  }, [open]);
}
