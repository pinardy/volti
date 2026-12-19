import { memo, useEffect, useRef, useState } from 'react';
import { isRenderCancelled, loadDoc } from '../pdf';
import { useStore } from '../store';
import { AnnotationLayer } from './AnnotationLayer';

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

/** Tablets cap canvas memory; stay well under the 16.7M pixel limit of iPadOS. */
const MAX_CANVAS_PIXELS = 12_000_000;

export const PageView = memo(function PageView({ scoreId, page, pt, width, pixelScale }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const bookmarked = useStore((s) => s.scores[scoreId]?.bookmarks.some((b) => b.page === page));

  useEffect(() => {
    let cancelled = false;
    let task: { cancel(): void; promise: Promise<unknown> } | undefined;
    (async () => {
      const pdfPage = await (await loadDoc(scoreId)).getPage(page);
      if (cancelled) return;
      let scale = (width / pt.w) * pixelScale;
      const area = pt.w * pt.h * scale * scale;
      if (area > MAX_CANVAS_PIXELS) scale *= Math.sqrt(MAX_CANVAS_PIXELS / area);
      const viewport = pdfPage.getViewport({ scale });
      // Render off-screen, then swap, so the old image stays up until the new one is ready.
      const buffer = document.createElement('canvas');
      buffer.width = Math.floor(viewport.width);
      buffer.height = Math.floor(viewport.height);
      task = pdfPage.render({ canvas: buffer, viewport });
      await task.promise;
      const canvas = canvasRef.current;
      if (cancelled || !canvas) return;
      canvas.width = buffer.width;
      canvas.height = buffer.height;
      canvas.getContext('2d')?.drawImage(buffer, 0, 0);
      buffer.width = buffer.height = 0;
      setState('ready');
    })().catch((error) => {
      if (!cancelled && !isRenderCancelled(error)) setState('error');
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [scoreId, page, pt.w, pt.h, width, pixelScale]);

  // Tell the stage when this page is drawn (or has failed), so a tab switch can reveal it.
  useEffect(() => {
    if (state !== 'loading') sheetRef.current?.dispatchEvent(new Event('pageready', { bubbles: true }));
  }, [state]);

  return (
    <div className="sheet" data-page={page} data-state={state} ref={sheetRef}>
      <canvas ref={canvasRef} className={state === 'ready' ? 'is-ready' : ''} />
      {state === 'error' && <p className="sheet-error">Page {page} could not be drawn. The PDF may be damaged.</p>}
      <AnnotationLayer scoreId={scoreId} page={page} pt={pt} cssScale={width / pt.w} />
      {bookmarked && <span className="ribbon" aria-label="Bookmarked page" />}
    </div>
  );
});
