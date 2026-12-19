import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { gestures, scrollBus } from '../gestures';
import { pageSize } from '../pdf';
import { useStore } from '../store';
import { Icon } from './Icon';
import { CroppedPage, NO_CROP } from './Viewer';

const GAP = 14;
const SPEEDS = [0.2, 0.3, 0.4, 0.5, 0.6, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

/**
 * All pages in one column that fills the width, scrolled with a finger, the
 * page-turn keys (a screen at a time) or automatically at a set speed.
 */
export function ScrollViewer({ scoreId }: { scoreId: string }) {
  const score = useStore((s) => s.scores[scoreId]);
  const position = useStore((s) => s.positions[scoreId]) ?? { page: 1, half: false };
  const paper = useStore((s) => s.settings.paper);
  const annotating = useStore((s) => s.annotating);
  const flash = useStore((s) => s.flash);
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [top, setTop] = useState(0);
  const [sizes, setSizes] = useState<Record<number, { w: number; h: number }>>({});
  const [playing, setPlaying] = useState(false);
  const reported = useRef(position.page);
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
      const width = box.w - GAP * 2;
      const scale = width / (size.w * (1 - crop.left - crop.right));
      const height = size.h * (1 - crop.top - crop.bottom) * scale;
      const entry = { page: p, size, crop, scale, top: y, width, height };
      y += height + GAP;
      return entry;
    });
  }, [sizes, count, box.w, score.crop, score.pageCrops]);
  const total = layout.length ? layout[layout.length - 1].top + layout[layout.length - 1].height + GAP : 0;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const pageAt = (y: number) => {
    const probe = y + (ref.current?.clientHeight ?? 0) * 0.3;
    const hit = layoutRef.current.find((l) => probe < l.top + l.height + GAP / 2);
    return hit?.page ?? count;
  };

  const onScroll = () => {
    const el = ref.current!;
    setTop(el.scrollTop);
    const page = pageAt(el.scrollTop);
    if (page !== reported.current) {
      reported.current = page;
      useStore.getState().setPosition(scoreId, { page, half: false });
    }
  };

  // A page chosen elsewhere (slider, bookmark, jump link, overview): scroll to it.
  useEffect(() => {
    if (!box.w || position.page === reported.current) return;
    const entry = layout[position.page - 1];
    if (!entry) return;
    reported.current = position.page;
    let y = entry.top - GAP;
    if (flash && flash.scoreId === scoreId && flash.page === position.page) {
      y = entry.top + (flash.y - entry.crop.top * entry.size.h) * entry.scale - box.h * 0.3;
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
      scrollBus.on((dir) => {
        const el = ref.current;
        if (!el) return;
        const atEnd = dir === 1 ? el.scrollTop + el.clientHeight >= el.scrollHeight - 2 : el.scrollTop <= 1;
        if (atEnd) useStore.getState().continueTab(dir);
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
      const avg = layoutRef.current.reduce((a, l) => a + l.height, 0) / Math.max(1, layoutRef.current.length);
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
  const press = useRef<{ id: number; x: number; y: number; at: number; scroll: number; moved: boolean; type: string } | null>(null);
  const onPointerDown = (e: ReactPointerEvent) => {
    if (gestures.isPalm(e.pointerType)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), scroll: ref.current!.scrollTop, moved: false, type: e.pointerType };
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) p.moved = true;
    if (p.moved && p.type === 'touch' && useStore.getState().annotating) ref.current!.scrollTop = p.scroll - (e.clientY - p.y);
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    const p = press.current;
    press.current = null;
    if (!p || p.id !== e.pointerId || p.moved || performance.now() - p.at > 700 || gestures.consumed.has(e.nativeEvent)) return;
    const s = useStore.getState();
    if (e.pointerType === 'touch' && s.annotating && s.settings.stylusOnly) return;
    const rect = ref.current!.getBoundingClientRect();
    const f = (e.clientX - rect.left) / rect.width;
    if (f < 0.22) s.turn(-1);
    else if (f > 0.78) s.turn(1);
    else if (s.locked) s.showToast('Performance lock is on. Press and hold the lock button to unlock.');
    else if (!s.annotating && !s.pendingLink) s.setBarsVisible(!s.barsVisible);
  };

  const pixelScale = window.devicePixelRatio || 1;
  const visible = layout.filter((l) => l.top + l.height > top - box.h && l.top < top + box.h * 2);

  return (
    <div className={`viewer scroller paper-${paper}${annotating ? ' is-annotating' : ''}`} ref={ref} onScroll={onScroll} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => (press.current = null)}>
      <div className="scroll-column" style={{ height: total }}>
        {box.w > 0 &&
          visible.map((l) => (
            <div key={l.page} className="leaf scroll-leaf" style={{ top: l.top, left: GAP, width: l.width, height: l.height }}>
              <CroppedPage scoreId={scoreId} page={l.page} pt={l.size} scale={l.scale} crop={l.crop} pixelScale={pixelScale} />
            </div>
          ))}
      </div>
      <div className="autoscroll" role="group" aria-label="Auto-scroll" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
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
  );
}
