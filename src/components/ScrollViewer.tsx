import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { gestures, scrollBus, underBars } from '../gestures';
import { moment } from '../hints';
import { pageSize } from '../pdf';
import { usePaper } from '../paper';
import { useStore } from '../store';
import { Icon } from './Icon';
import { CroppedPage, NO_CROP } from './Viewer';

const GAP = 14;
/** A page that is cut shrinks to a strip this high, so the music runs on past it. */
const CUT_STRIP = 44;
const SPEEDS = [0.2, 0.3, 0.4, 0.5, 0.6, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
/** The column can be pinched wider than the screen, up to this many times its width. */
const MAX_ZOOM = 3;
/** Within this of fitting the width, a pinch settles back to fit. */
const SNAP_ZOOM = 1.06;
const DOUBLE_TAP_MS = 260;
const DOUBLE_TAP_PX = 40;
const DOUBLE_TAP_ZOOM = 2;
/** Each score's zoom, so switching tabs and back finds it as you left it. */
const savedZooms = new Map<string, number>();

/**
 * All pages in one column that fills the width, scrolled with a finger, the
 * page-turn keys (a screen at a time) or automatically at a set speed.
 */
export function ScrollViewer({ scoreId }: { scoreId: string }) {
  const score = useStore((s) => s.scores[scoreId]);
  const position = useStore((s) => s.positions[scoreId]) ?? { page: 1, half: false };
  const paper = usePaper();
  const annotating = useStore((s) => s.annotating);
  const flash = useStore((s) => s.flash);
  const locked = useStore((s) => s.locked);
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const boxRef = useRef(box);
  boxRef.current = box;
  // Where the column was scrolled to when the pages to draw were last worked out.
  const [top, setTop] = useState(0);
  const topRef = useRef(top);
  topRef.current = top;
  const [sizes, setSizes] = useState<Record<number, { w: number; h: number }>>({});
  const [playing, setPlaying] = useState(false);
  const reported = useRef(position.page);
  const columnRef = useRef<HTMLDivElement>(null);
  // 1 fits the column to the width of the screen; more makes it wider, and it then scrolls sideways too.
  const [zoom, setZoom] = useState(() => savedZooms.get(scoreId) ?? 1);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  /** After a zoom: the point of the column (at the new zoom) to put under a point of the screen. */
  const anchor = useRef<{ px: number; py: number; fx: number; fy: number } | null>(null);
  const count = score.pageCount;
  const speed = score.scrollSpeed ?? 0.5;

  useEffect(() => {
    useStore.getState().setSpread(false);
  }, []);

  useEffect(() => {
    const el = ref.current!;
    const observer = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Page sizes, first page first so the column can be laid out straight away.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      for (let p = 1; p <= count; p += 8) {
        const batch = await Promise.all(Array.from({ length: Math.min(8, count - p + 1) }, (_, i) => pageSize(scoreId, p + i).then((s) => [p + i, s] as const)));
        if (cancelled) return;
        setSizes((cur) => ({ ...cur, ...Object.fromEntries(batch) }));
      }
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [scoreId, count]);

  // Where each page sits in the column.
  const layout = useMemo(() => {
    const fallback = sizes[1] ?? { w: 595, h: 842 };
    let y = GAP;
    return Array.from({ length: count }, (_, i) => {
      const p = i + 1;
      const size = sizes[p] ?? fallback;
      const crop = score.pageCrops?.[p] ?? score.crop ?? NO_CROP;
      const width = box.w * zoom - GAP * 2;
      const scale = width / (size.w * (1 - crop.left - crop.right));
      const cut = !!score.cutPages?.includes(p);
      const height = cut ? CUT_STRIP : size.h * (1 - crop.top - crop.bottom) * scale;
      const entry = { page: p, cut, size, crop, scale, top: y, width, height };
      y += height + GAP;
      return entry;
    });
  }, [sizes, count, box.w, zoom, score.crop, score.pageCrops, score.cutPages]);
  const total = layout.length ? layout[layout.length - 1].top + layout[layout.length - 1].height + GAP : 0;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const pageAt = (y: number) => {
    const probe = y + (ref.current?.clientHeight ?? 0) * 0.3;
    const hit = layoutRef.current.find((l) => probe < l.top + l.height + GAP / 2);
    return hit?.page ?? count;
  };

  /** The pages to keep drawn when scrolled to `y`: those on screen, a screen behind and two ahead. */
  const pagesNear = (y: number, pages = layoutRef.current, h = boxRef.current.h) => pages.filter((l) => l.top + l.height > y - h && l.top < y + h * 2);

  const onScroll = () => {
    const el = ref.current!;
    // Scrolling fires every frame, but the pages to draw change only every screenful or so:
    // redraw the column only then, and leave the scrolling itself to the browser.
    const now = pagesNear(el.scrollTop);
    const before = pagesNear(topRef.current);
    if (now.length !== before.length || now[0] !== before[0]) {
      topRef.current = el.scrollTop;
      setTop(el.scrollTop);
    }
    const page = pageAt(el.scrollTop);
    if (page !== reported.current) {
      reported.current = page;
      useStore.getState().setPosition(scoreId, { page, half: false });
    }
  };

  /** Zoom to `next`, keeping the point of the music at (fx, fy) on the screen where it is. */
  const zoomTo = (next: number, fx: number, fy: number) => {
    const el = ref.current!;
    const from = zoomRef.current;
    const to = next < SNAP_ZOOM ? 1 : Math.min(MAX_ZOOM, next);
    const column = columnRef.current;
    if (to === from) {
      if (column) column.style.transform = '';
      return;
    }
    anchor.current = { px: ((el.scrollLeft + fx) * to) / from, py: ((el.scrollTop + fy) * to) / from, fx, fy };
    setZoom(to);
  };

  // Once the column is laid out at the new zoom, drop the stand-in scaling and put the music back under the fingers.
  useLayoutEffect(() => {
    const el = ref.current!;
    if (columnRef.current) columnRef.current.style.transform = '';
    const a = anchor.current;
    anchor.current = null;
    if (zoom > 1 && !savedZooms.has(scoreId) && !useStore.getState().annotating) moment('zoom');
    if (zoom > 1) savedZooms.set(scoreId, zoom);
    else savedZooms.delete(scoreId);
    if (!a) return;
    el.scrollLeft = a.px - a.fx;
    el.scrollTop = a.py - a.fy;
    setTop(el.scrollTop);
  }, [zoom, scoreId]);

  // When the column is laid out afresh (page sizes arrive, the screen turns), work out the pages to draw from where it really is.
  useLayoutEffect(() => {
    const el = ref.current!;
    if (el.scrollTop !== topRef.current) setTop(el.scrollTop);
  }, [layout, box.h]);

  // Two-finger pinch, and Ctrl + wheel (which is also a trackpad pinch). While the fingers move the
  // column is only scaled as a picture; it is laid out and redrawn sharp once, when they lift.
  useEffect(() => {
    const el = ref.current!;
    let start: { distance: number; px: number; py: number; left: number; top: number } | null = null;
    let k = 1;
    let fx = 0;
    let fy = 0;
    const read = (e: TouchEvent, left: number, top: number) => {
      const [a, b] = [e.touches[0], e.touches[1]];
      return { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, x: (a.clientX + b.clientX) / 2 - left, y: (a.clientY + b.clientY) / 2 - top };
    };
    const stop = () => {
      start = null;
      gestures.lastPinchAt = performance.now();
    };
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 2 || useStore.getState().locked || gestures.isPalm('touch')) return;
      const rect = el.getBoundingClientRect();
      const g = read(e, rect.left, rect.top);
      start = { distance: g.distance, px: el.scrollLeft + g.x, py: el.scrollTop + g.y, left: rect.left, top: rect.top };
      k = 1;
      fx = g.x;
      fy = g.y;
      gestures.pinching = true;
      gestures.cancelDrawing();
      press.current = null;
      setPlaying(false);
    };
    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length < 2) return;
      // The browser has already begun scrolling with these fingers and will not hand them over.
      if (!e.cancelable) {
        if (columnRef.current) columnRef.current.style.transform = '';
        return stop();
      }
      e.preventDefault();
      const g = read(e, start.left, start.top);
      const from = zoomRef.current;
      k = Math.max(0.85, Math.min(MAX_ZOOM * 1.1, (from * g.distance) / start.distance)) / from;
      fx = g.x;
      fy = g.y;
      if (columnRef.current) columnRef.current.style.transform = `translate(${el.scrollLeft + fx - start.px * k}px, ${el.scrollTop + fy - start.py * k}px) scale(${k})`;
    };
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length === 0) gestures.pinching = false;
      if (!start || e.touches.length >= 2) return;
      const from = start;
      stop();
      // Scroll so the stand-in picture sits where the real layout will, then lay it out.
      const to = zoomRef.current * k < SNAP_ZOOM ? 1 : Math.min(MAX_ZOOM, zoomRef.current * k);
      if (to === zoomRef.current) {
        if (columnRef.current) columnRef.current.style.transform = '';
        return;
      }
      anchor.current = { px: (from.px * to) / zoomRef.current, py: (from.py * to) / zoomRef.current, fx, fy };
      setZoom(to);
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey || useStore.getState().locked) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const next = Math.max(1, Math.min(MAX_ZOOM, zoomRef.current * Math.exp(-e.deltaY / 240)));
      if (next === zoomRef.current) return;
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      anchor.current = { px: ((el.scrollLeft + x) * next) / zoomRef.current, py: ((el.scrollTop + y) * next) / zoomRef.current, fx: x, fy: y };
      setZoom(next);
    };
    // A stylus that is about to start marking must not scroll the column instead. The page only
    // becomes unscrollable once annotating, which is too late for the stroke that starts it.
    let penAt = -Infinity;
    const onPenDown = (e: PointerEvent) => {
      if (e.pointerType === 'pen') penAt = performance.now();
    };
    const holdForPen = (e: TouchEvent) => {
      const s = useStore.getState();
      if (s.annotating || !s.settings.penStarts || s.locked || s.pendingLink || !e.cancelable) return;
      const stylus = (e.changedTouches[0] as Touch & { touchType?: string })?.touchType === 'stylus' || performance.now() - penAt < 80;
      if (stylus && (e.target as Element).closest?.('.ink-main')) e.preventDefault();
    };
    el.addEventListener('pointerdown', onPenDown, true);
    el.addEventListener('touchstart', holdForPen, { passive: false });
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', onPenDown, true);
      el.removeEventListener('touchstart', holdForPen);
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
      el.removeEventListener('wheel', onWheel);
    };
  }, []);

  // A page chosen elsewhere (slider, bookmark, jump link, overview): scroll to it.
  useEffect(() => {
    if (!box.w || position.page === reported.current) return;
    const entry = layout[position.page - 1];
    if (!entry) return;
    reported.current = position.page;
    let y = entry.top - GAP;
    if (flash && flash.scoreId === scoreId && flash.page === position.page) {
      if (!entry.cut) y = entry.top + (flash.y - entry.crop.top * entry.size.h) * entry.scale - box.h * 0.3;
    }
    ref.current!.scrollTo({ top: Math.max(0, y) });
  }, [position.page, box.w, layout]); // eslint-disable-line react-hooks/exhaustive-deps

  // Restore the remembered page once the column is laid out.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !box.w || !sizes[1]) return;
    restored.current = true;
    const entry = layout[position.page - 1];
    if (entry && position.page > 1) ref.current!.scrollTo({ top: entry.top - GAP });
  }, [box.w, sizes, layout, position.page]);

  // Page-turn keys, pedals, edge taps and head turns move a screen at a time.
  useEffect(
    () =>
      scrollBus.on((dir, held) => {
        const el = ref.current;
        if (!el) return;
        const atEnd = dir === 1 ? el.scrollTop + el.clientHeight >= el.scrollHeight - 2 : el.scrollTop <= 1;
        if (atEnd) useStore.getState().continueTab(dir, held);
        else el.scrollBy({ top: dir * el.clientHeight * 0.85, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }),
    [],
  );

  // Auto-scroll at the score's speed (pages a minute, measured on this score's pages).
  useEffect(() => {
    if (!playing) return;
    const el = ref.current!;
    let last = performance.now();
    let carry = 0;
    let frame = 0;
    const tick = (now: number) => {
      const played = layoutRef.current.filter((l) => !l.cut);
      const avg = played.reduce((a, l) => a + l.height, 0) / Math.max(1, played.length);
      carry += ((useStore.getState().scores[scoreId]?.scrollSpeed ?? 0.5) * avg * (now - last)) / 60000;
      last = now;
      if (carry >= 1) {
        const step = Math.floor(carry);
        carry -= step;
        el.scrollTop += step;
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) {
          setPlaying(false);
          return;
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, scoreId]);

  useEffect(() => {
    if (annotating) setPlaying(false);
  }, [annotating]);

  const setSpeed = (dir: 1 | -1) => {
    const i = SPEEDS.findIndex((s) => s >= speed - 1e-6);
    const next = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (i < 0 ? SPEEDS.length - 1 : i) + dir))];
    useStore.getState().updateScore(scoreId, { scrollSpeed: next });
  };

  // Taps: edges scroll a screen, the middle shows or hides the bars. While annotating,
  // a finger drags the column by hand (the ink layer keeps the browser from scrolling, so the pen can draw).
  const press = useRef<{ id: number; x: number; y: number; at: number; scroll: number; left: number; moved: boolean; type: string; size: number } | null>(null);
  const onPointerDown = (e: ReactPointerEvent) => {
    if (gestures.isPalm(e.pointerType)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), scroll: ref.current!.scrollTop, left: ref.current!.scrollLeft, moved: false, type: e.pointerType, size: Math.max(e.width, e.height) };
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    // The widest the contact has been. Read while it is down: a lifting finger no longer reports it.
    p.size = Math.max(p.size, e.width, e.height);
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) p.moved = true;
    if (p.moved && p.type === 'touch' && useStore.getState().annotating && !gestures.pinching) {
      ref.current!.scrollTop = p.scroll - (e.clientY - p.y);
      ref.current!.scrollLeft = p.left - (e.clientX - p.x);
    }
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    const p = press.current;
    press.current = null;
    if (!p || p.id !== e.pointerId || p.moved || performance.now() - p.at > 700 || gestures.consumed.has(e.nativeEvent)) return;
    const s = useStore.getState();
    // While annotating in stylus-only mode only a deliberate fingertip tap counts, so a resting palm cannot scroll the music away.
    if (e.pointerType === 'touch' && s.annotating && s.settings.stylusOnly && !gestures.isFingertip(p.size, performance.now() - p.at)) return;
    const rect = ref.current!.getBoundingClientRect();
    const f = (e.clientX - rect.left) / rect.width;
    if (f < 0.22) s.turn(-1);
    else if (f > 0.78) s.turn(1);
    else if (s.locked) s.showToast('Performance lock is on. Press and hold the lock button to unlock.');
    else if (!s.annotating && !s.pendingLink) {
      // A second tap close by zooms in on that spot (or back out). A single tap shows or hides bars that float over
      // the page at once; bars that take room wait until it is clear no second tap is coming, or the page would resize under the zoom.
      const fx = e.clientX - rect.left;
      const fy = e.clientY - rect.top;
      const last = middleTap.current;
      window.clearTimeout(last.timer);
      if (last.at && performance.now() - last.at < DOUBLE_TAP_MS && Math.hypot(fx - last.x, fy - last.y) < DOUBLE_TAP_PX) {
        middleTap.current = { at: 0, x: 0, y: 0, timer: 0, undo: null };
        // The first tap already showed or hid the bars; a double tap leaves them as they were.
        if (last.undo !== null) s.setBarsVisible(last.undo);
        zoomTo(zoomRef.current > 1 ? 1 : DOUBLE_TAP_ZOOM, zoomRef.current > 1 ? 0 : fx, fy);
        return;
      }
      const atOnce = s.settings.autoHideBars && !underBars(e.clientY);
      if (atOnce) s.setBarsVisible(!s.barsVisible);
      middleTap.current = {
        at: performance.now(),
        x: fx,
        y: fy,
        undo: atOnce ? s.barsVisible : null,
        timer: window.setTimeout(() => {
          middleTap.current.at = 0;
          const now = useStore.getState();
          if (!atOnce) now.setBarsVisible(!now.barsVisible);
        }, DOUBLE_TAP_MS),
      };
    }
  };
  const middleTap = useRef<{ at: number; x: number; y: number; timer: number; undo: boolean | null }>({ at: 0, x: 0, y: 0, timer: 0, undo: null });
  useEffect(() => () => window.clearTimeout(middleTap.current.timer), []);

  const pixelScale = window.devicePixelRatio || 1;
  const visible = pagesNear(top, layout, box.h);

  return (
    <div className={`viewer scroller paper-${paper}${annotating ? ' is-annotating' : ''}${zoom > 1 ? ' is-zoomed' : ''}`} ref={ref} onScroll={onScroll} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => (press.current = null)}>
      <div className="scroll-column" ref={columnRef} style={{ height: total, width: box.w * zoom || undefined }}>
        {box.w > 0 &&
          visible.map((l) =>
            l.cut ? (
              <div key={l.page} className="cut-strip" style={{ top: l.top, left: GAP, width: l.width, height: l.height }}>
                Page {l.page} is cut
                {!locked && (
                  <button className="chip" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onClick={() => useStore.getState().setPageCut(scoreId, l.page, false)}>
                    Play it
                  </button>
                )}
              </div>
            ) : (
            <div key={l.page} className="leaf scroll-leaf" style={{ top: l.top, left: GAP, width: l.width, height: l.height }}>
              <CroppedPage scoreId={scoreId} page={l.page} pt={l.size} scale={l.scale} crop={l.crop} pixelScale={pixelScale} />
            </div>
            ),
          )}
      </div>
      {/* Pinned to the bottom of the screen, also when the column is wider than it. */}
      <div className="scroll-tools" style={{ width: box.w || undefined }} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      {zoom > 1 && (
        <button className="zoom-reset" onClick={() => zoomTo(1, 0, box.h / 2)}>
          Fit width
        </button>
      )}
      <div className="autoscroll" role="group" aria-label="Auto-scroll">
        <button className="icon-btn" aria-label="Slower" onClick={() => setSpeed(-1)} disabled={speed <= SPEEDS[0]}>
          <Icon name="left" size={18} />
        </button>
        <span className="autoscroll-speed" aria-live="polite">
          {String(speed)}
          <small>pages a minute</small>
        </span>
        <button className="icon-btn" aria-label="Faster" onClick={() => setSpeed(1)} disabled={speed >= SPEEDS[SPEEDS.length - 1]}>
          <Icon name="right" size={18} />
        </button>
        <button className={`icon-btn${playing ? ' is-on' : ''}`} aria-label={playing ? 'Pause auto-scroll' : 'Start auto-scroll'} aria-pressed={playing} onClick={() => setPlaying(!playing)}>
          <Icon name={playing ? 'pause' : 'play'} size={18} />
        </button>
      </div>
      </div>
    </div>
  );
}
