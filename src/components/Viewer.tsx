import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { gestures } from '../gestures';
import { pageSize } from '../pdf';
import { useStore } from '../store';
import type { Crop } from '../types';
import { PageView } from './PageView';
import { ScrollViewer } from './ScrollViewer';

export const NO_CROP: Crop = { top: 0, right: 0, bottom: 0, left: 0 };

/** One page with its margins cut away: the full page is drawn, offset inside a window the size of the cropped area. */
export function CroppedPage(props: { scoreId: string; page: number; pt: { w: number; h: number }; scale: number; crop: Crop; pixelScale: number }) {
  const { pt, scale, crop } = props;
  return (
    <div className="crop-frame" style={{ left: -crop.left * pt.w * scale, top: -crop.top * pt.h * scale, width: pt.w * scale, height: pt.h * scale }}>
      <PageView scoreId={props.scoreId} page={props.page} pt={pt} width={pt.w * scale} pixelScale={props.pixelScale} />
    </div>
  );
}

interface View {
  zoom: number;
  tx: number;
  ty: number;
}

const HOME: View = { zoom: 1, tx: 0, ty: 0 };
const MAX_ZOOM = 4;

type Sizes = Record<number, { w: number; h: number }>;

function usePageSizes(scoreId: string, pages: number[]) {
  const [sizes, setSizes] = useState<Sizes>({});
  const [failed, setFailed] = useState<string | null>(null);
  const wanted = pages.join(',');
  useEffect(() => {
    let cancelled = false;
    Promise.all(pages.map((p) => pageSize(scoreId, p).then((size) => [p, size] as const)))
      .then((entries) => {
        if (!cancelled) setSizes((current) => ({ ...current, ...Object.fromEntries(entries) }));
      })
      .catch((error: unknown) => {
        if (!cancelled) setFailed(error instanceof Error ? error.message : 'This PDF could not be opened.');
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scoreId, wanted]);
  return { sizes, failed };
}

export function Viewer({ scoreId }: { scoreId: string }) {
  const layout = useStore((s) => s.settings.layout);
  return layout === 'scroll' ? <ScrollViewer scoreId={scoreId} /> : <PagedViewer scoreId={scoreId} />;
}

function PagedViewer({ scoreId }: { scoreId: string }) {
  const score = useStore((s) => s.scores[scoreId]);
  const position = useStore((s) => s.positions[scoreId]) ?? { page: 1, half: false };
  const twoPages = useStore((s) => s.settings.twoPages);
  const paper = useStore((s) => s.settings.paper);
  const locked = useStore((s) => s.locked);
  const cropOf = (p: number) => score.pageCrops?.[p] ?? score.crop ?? NO_CROP;
  const turn = useStore((s) => s.turn);

  const frameRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>(HOME);
  const viewRef = useRef(view);
  viewRef.current = view;
  const [zoomStep, setZoomStep] = useState(1);

  useEffect(() => {
    const frame = frameRef.current!;
    const observer = new ResizeObserver(() => {
      const w = frame.clientWidth;
      const h = frame.clientHeight;
      setBox({ w, h });
      // Keep the zoom level (handy for cropping margins) but stay inside the new frame.
      setView((v) => ({ zoom: v.zoom, tx: Math.min(0, Math.max(w - w * v.zoom, v.tx)), ty: Math.min(0, Math.max(h - h * v.zoom, v.ty)) }));
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  // Claim every touch move on the page area. Without this the browser still treats a brisk
  // swipe as a fling, and swallows the next tap on any button for a moment afterwards.
  useEffect(() => {
    const frame = frameRef.current!;
    const claim = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };
    frame.addEventListener('touchmove', claim, { passive: false });
    return () => frame.removeEventListener('touchmove', claim);
  }, []);

  const count = score.pageCount;
  const spread = twoPages && box.w > box.h && count > 1;
  // Wait for the frame's size: before it is measured the viewer would briefly report a single page.
  const measured = box.w > 0;
  useEffect(() => {
    if (measured) useStore.getState().setSpread(spread);
  }, [spread, measured]);

  const page = Math.min(position.page, count);
  const left = spread ? page - ((page - 1) % 2) : page;
  const half = !spread && position.half && page < count;
  const shown = spread ? [left, left + 1].filter((p) => p <= count) : [page];
  // Sizes for what is on screen plus the next page, so a turn never waits.
  const needed = [...new Set([...shown, Math.min(count, shown[shown.length - 1] + 1)])];
  const { sizes, failed } = usePageSizes(scoreId, needed);

  const clamp = (v: View): View => {
    const zoom = Math.max(1, Math.min(MAX_ZOOM, v.zoom));
    return {
      zoom,
      tx: Math.min(0, Math.max(box.w - box.w * zoom, v.tx)),
      ty: Math.min(0, Math.max(box.h - box.h * zoom, v.ty)),
    };
  };

  const settle = (v: View) => {
    const next = v.zoom < 1.06 ? HOME : clamp(v);
    setView(next);
    setZoomStep(next.zoom <= 1.25 ? 1 : next.zoom <= 2.4 ? 2 : 3);
  };

  // ---- Two-finger pinch and pan (tracked in the capture phase so it also works over the ink layer).
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; cx: number; cy: number; view: View } | null>(null);
  const suppressTap = useRef(false);

  // A stylus landing cancels any pinch or pan the resting hand had started.
  useEffect(
    () =>
      gestures.onPenDown(() => {
        if (pinch.current) setView(pinch.current.view);
        pinch.current = null;
        single.current = null;
        touches.current.clear();
        suppressTap.current = true;
      }),
    [],
  );

  const pinchGeometry = () => {
    const [a, b] = [...touches.current.values()];
    const rect = frameRef.current!.getBoundingClientRect();
    return { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2 - rect.left, cy: (a.y + b.y) / 2 - rect.top };
  };

  const onPointerDownCapture = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'touch' || gestures.isPalm('touch') || useStore.getState().locked) return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.current.size === 2) {
      gestures.pinching = true;
      gestures.cancelDrawing();
      single.current = null;
      suppressTap.current = true;
      pinch.current = { ...pinchGeometry(), view: viewRef.current };
    }
  };

  const onPointerMoveCapture = (e: ReactPointerEvent) => {
    const touch = touches.current.get(e.pointerId);
    if (!touch) return;
    touch.x = e.clientX;
    touch.y = e.clientY;
    const start = pinch.current;
    if (!start || touches.current.size < 2) return;
    const now = pinchGeometry();
    const zoom = Math.max(0.8, Math.min(MAX_ZOOM, (start.view.zoom * now.distance) / start.distance));
    const ratio = zoom / start.view.zoom;
    const next = { zoom, tx: now.cx - (start.cx - start.view.tx) * ratio, ty: now.cy - (start.cy - start.view.ty) * ratio };
    setView(zoom >= 1 ? clamp(next) : next);
  };

  const onPointerEndCapture = (e: ReactPointerEvent) => {
    if (!touches.current.delete(e.pointerId)) return;
    if (pinch.current && touches.current.size < 2) {
      pinch.current = null;
      gestures.lastPinchAt = performance.now();
      settle(viewRef.current);
    }
    if (touches.current.size === 0) gestures.pinching = false;
  };

  // ---- One finger (or the mouse): pan when zoomed in, swipe to turn otherwise.
  const single = useRef<{ id: number; x: number; y: number; at: number; view: View; moved: boolean } | null>(null);

  const onPointerDown = (e: ReactPointerEvent) => {
    if (gestures.pinching || gestures.isPalm(e.pointerType)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    suppressTap.current = false;
    single.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), view: viewRef.current, moved: false };
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const s = single.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.moved && Math.hypot(dx, dy) > 10) s.moved = true;
    if (s.moved && s.view.zoom > 1 && !useStore.getState().locked) setView(clamp({ zoom: s.view.zoom, tx: s.view.tx + dx, ty: s.view.ty + dy }));
  };

  const onPointerUp = (e: ReactPointerEvent) => {
    const s = single.current;
    if (!s || s.id !== e.pointerId) return;
    single.current = null;
    const quick = performance.now() - s.at < 700;
    if (!s.moved) {
      // A tap. (Handled here, not on "click": browsers swallow the click that follows a quick swipe.)
      // While annotating in stylus-only mode a finger tap does nothing, so a resting palm cannot flip the page.
      const st = useStore.getState();
      const palmSafe = e.pointerType === 'touch' && st.annotating && st.settings.stylusOnly;
      if (quick && !palmSafe && !suppressTap.current && !gestures.consumed.has(e.nativeEvent)) tap(e.clientX);
      return;
    }
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (s.view.zoom === 1 && quick && Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.5) turn(dx < 0 ? 1 : -1);
  };

  // Taps: left and right edges turn the page, the middle shows or hides the bars.
  const tap = (clientX: number) => {
    const rect = frameRef.current!.getBoundingClientRect();
    const fraction = (clientX - rect.left) / rect.width;
    if (fraction < 0.22) turn(-1);
    else if (fraction > 0.78) turn(1);
    else {
      const s = useStore.getState();
      if (s.locked) s.showToast('Performance lock is on. Press and hold the lock button to unlock.');
      else if (!s.annotating && !s.pendingLink) s.setBarsVisible(!s.barsVisible);
    }
  };

  const onWheel = (e: ReactWheelEvent) => {
    if (!e.ctrlKey || useStore.getState().locked) return;
    const rect = frameRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    const zoom = Math.max(1, Math.min(MAX_ZOOM, v.zoom * Math.exp(-e.deltaY / 240)));
    const ratio = zoom / v.zoom;
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    settle({ zoom, tx: cx - (cx - v.tx) * ratio, ty: cy - (cy - v.ty) * ratio });
  };

  const slot = spread ? box.w / 2 : box.w;
  const pixelScale = (window.devicePixelRatio || 1) * zoomStep;
  const fit = (p: number) => {
    const size = sizes[p];
    if (!size || !box.w) return null;
    const crop = cropOf(p);
    const cw = size.w * (1 - crop.left - crop.right);
    const ch = size.h * (1 - crop.top - crop.bottom);
    const scale = Math.min(slot / cw, box.h / ch);
    return { size, scale, width: cw * scale, height: ch * scale };
  };

  return (
    <div
      ref={frameRef}
      className={`viewer paper-${paper}`}
      onPointerDownCapture={onPointerDownCapture}
      onPointerMoveCapture={onPointerMoveCapture}
      onPointerUpCapture={onPointerEndCapture}
      onPointerCancelCapture={onPointerEndCapture}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (single.current = null)}
      onWheel={onWheel}
    >
      {failed && <p className="viewer-message">{failed}</p>}
      <div className="spread" style={{ transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.zoom})` }}>
        {half
          ? (() => {
              const current = fit(page);
              const next = sizes[page + 1];
              if (!current) return null;
              return (
                <div className="leaf" style={{ width: current.width, height: current.height }}>
                  <CroppedPage scoreId={scoreId} page={page} pt={current.size} scale={current.scale} crop={cropOf(page)} pixelScale={pixelScale} />
                  {next && (
                    <div className="leaf-next">
                      <CroppedPage scoreId={scoreId} page={page + 1} pt={next} scale={current.scale * (current.size.w / next.w)} crop={cropOf(page + 1)} pixelScale={pixelScale} />
                    </div>
                  )}
                  <div className="leaf-rule" />
                </div>
              );
            })()
          : shown.map((p) => {
              const fitted = fit(p);
              return fitted ? (
                <div key={p} className="leaf" style={{ width: fitted.width, height: fitted.height }}>
                  <CroppedPage scoreId={scoreId} page={p} pt={fitted.size} scale={fitted.scale} crop={cropOf(p)} pixelScale={pixelScale} />
                </div>
              ) : null;
            })}
      </div>
      {view.zoom > 1 && !locked && (
        <button
          className="zoom-reset"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => settle(HOME)}
        >
          Fit page
        </button>
      )}
    </div>
  );
}
