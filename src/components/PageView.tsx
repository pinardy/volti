import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cleanUpOf } from '../cleanUp';
import { drawPage, keepPage, takePage, type PageSpec } from '../pageCache';
import { holdPage, isRenderCancelled } from '../pdf';
import { useStore } from '../store';
import { AnnotationLayer } from './AnnotationLayer';
import { MarkingsGuard } from './MarkingsGuard';

interface Props {
  scoreId: string;
  page: number;
  /** Page size in PDF points. */
  pt: { w: number; h: number };
  /** Width in CSS pixels at zoom 1. */
  width: number;
  /** Device pixels to render per CSS pixel (device pixel ratio × zoom step). */
  pixelScale: number;
}

/**
 * Show a drawn page cleaned up, if its score is: the canvas through a filter, and so the copies of bars pasted
 * onto the page, which are pictures of a page as well. Markings are left as they are.
 */
function dress(sheet: HTMLElement | null, { scoreId, page }: PageSpec, canvas: HTMLCanvasElement) {
  const filter = cleanUpOf(scoreId, page, canvas);
  canvas.style.filter = filter;
  if (filter) sheet?.style.setProperty('--clean-up', filter);
  else sheet?.style.removeProperty('--clean-up');
}

export const PageView = memo(function PageView({ scoreId, page, pt, width, pixelScale }: Props) {
  const holderRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  /** The drawn page now on screen. It goes back to the page cache when another takes its place. */
  const shown = useRef<{ spec: PageSpec; canvas: HTMLCanvasElement } | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const bookmarked = useStore((s) => s.scores[scoreId]?.bookmarks.some((b) => b.page === page));
  const cleanUp = useStore((s) => !!s.scores[scoreId]?.cleanUp);

  // Before the browser paints: a page already drawn (the usual case for a page turn) shows without a blank moment.
  useLayoutEffect(() => {
    const spec: PageSpec = { scoreId, page, pt: { w: pt.w, h: pt.h }, width, pixelScale };
    const release = holdPage(scoreId, page);
    // The old image stays up until the new one is ready, then they swap.
    const show = (canvas: HTMLCanvasElement) => {
      const old = shown.current;
      shown.current = { spec, canvas };
      // Before it goes on screen, so that no frame shows the page uncleaned.
      dress(sheetRef.current, spec, canvas);
      holderRef.current?.replaceChildren(canvas);
      if (old) keepPage(old.spec, old.canvas);
      setState('ready');
    };
    const drawn = takePage(spec);
    if (drawn) {
      show(drawn);
      return release;
    }
    let cancelled = false;
    const job = drawPage(spec);
    job.promise.then(
      (canvas) => {
        if (cancelled) keepPage(spec, canvas);
        else show(canvas);
      },
      (error) => {
        if (!cancelled && !isRenderCancelled(error)) setState('error');
      },
    );
    return () => {
      cancelled = true;
      job.cancel();
      release();
    };
  }, [scoreId, page, pt.w, pt.h, width, pixelScale]);

  // Switched on or off (here or in another window): the page on screen changes at once, with nothing drawn again.
  useLayoutEffect(() => {
    if (shown.current) dress(sheetRef.current, shown.current.spec, shown.current.canvas);
  }, [cleanUp]);

  useLayoutEffect(
    () => () => {
      const last = shown.current;
      shown.current = null;
      if (last) keepPage(last.spec, last.canvas);
    },
    [],
  );

  // Tell the stage when this page is drawn (or has failed), so a tab switch can reveal it.
  useEffect(() => {
    if (state !== 'loading') sheetRef.current?.dispatchEvent(new Event('pageready', { bubbles: true }));
  }, [state]);

  return (
    <div className="sheet" data-page={page} data-state={state} ref={sheetRef}>
      <div className="sheet-canvas" ref={holderRef} />
      {state === 'error' && <p className="sheet-error">Page {page} could not be drawn. The PDF may be damaged.</p>}
      <MarkingsGuard scoreId={scoreId} page={page} pt={pt}>
        <AnnotationLayer scoreId={scoreId} page={page} pt={pt} cssScale={width / pt.w} />
      </MarkingsGuard>
      {bookmarked && <span className="ribbon" aria-label="Bookmarked page" />}
    </div>
  );
});
