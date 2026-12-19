import { useEffect, type RefObject } from 'react';
import { useStore, type State } from './store';

/** Longest the old score stays on screen while the new one draws. */
const MAX_HOLD_MS = 1500;

const viewerKey = (s: State) => (s.activeId ? `${s.activeId}:${s.scores[s.activeId]?.rev ?? 0}:${s.settings.layout}` : '');

/** A still copy of a viewer, canvases included, that no longer reacts to anything. */
function snapshot(viewer: HTMLElement): HTMLElement {
  const copy = viewer.cloneNode(true) as HTMLElement;
  const from = viewer.querySelectorAll('canvas');
  const to = copy.querySelectorAll('canvas');
  from.forEach((canvas, i) => {
    const target = to[i];
    if (!canvas.width || !canvas.height) return;
    target.width = canvas.width;
    target.height = canvas.height;
    target.getContext('2d')?.drawImage(canvas, 0, 0);
  });
  copy.setAttribute('aria-hidden', 'true');
  copy.setAttribute('inert', '');
  return copy;
}

/**
 * Switching tabs builds a fresh viewer, whose pages show up blank before they are drawn.
 * Keep a still picture of the old score over it until every page on screen is drawn, so
 * the switch is a single clean change rather than a flicker.
 */
export function useSeamlessSwitch(stageRef: RefObject<HTMLElement | null>, coverRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let timer = 0;
    const clear = () => {
      window.clearTimeout(timer);
      coverRef.current?.replaceChildren();
    };
    const liveSheets = () => stageRef.current?.querySelectorAll<HTMLElement>(':scope > .viewer .sheet') ?? [];
    const onPageReady = (e: Event) => {
      const cover = coverRef.current;
      if (!(e.target instanceof Node) || !stageRef.current?.contains(e.target)) return;
      if (!cover?.firstChild) return;
      const sheets = [...liveSheets()];
      if (sheets.length && sheets.every((sheet) => sheet.dataset.state !== 'loading')) clear();
    };

    // Store updates arrive here before React redraws, while the old viewer is still on screen.
    const unsubscribe = useStore.subscribe((s, prev) => {
      if (viewerKey(s) === viewerKey(prev) || !prev.activeId || !s.activeId) return;
      const cover = coverRef.current;
      const viewer = stageRef.current?.querySelector<HTMLElement>(':scope > .viewer');
      if (!cover || !viewer) return;
      // Switching again before the last switch finished: the picture already up is the last good one.
      if (!cover.firstChild) cover.append(snapshot(viewer));
      window.clearTimeout(timer);
      timer = window.setTimeout(clear, MAX_HOLD_MS);
    });

    // On the document: the stage itself is not there yet while the library loads.
    document.addEventListener('pageready', onPageReady);
    return () => {
      unsubscribe();
      document.removeEventListener('pageready', onPageReady);
      clear();
    };
  }, [stageRef, coverRef]);
}
