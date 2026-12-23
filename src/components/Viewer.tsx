import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { gestures, underBars } from '../gestures';
import { moment } from '../hints';
import { drawAhead, type PageSpec } from '../pageCache';
import { pageSize } from '../pdf';
import { usePaper } from '../paper';
import { carriesOn, type CarriedBox } from '../carry';
import { broughtForward, orderOf, pageAfter } from '../playOrder';
import { carriedFrom, pageBeside, pageKey, useStore } from '../store';
import { turnedIn } from '../turning';
import { layersOf, type Crop, type Position } from '../types';
import { warmInk } from './Ink';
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

/** Room between bars brought forward from the page before and the page itself, in CSS pixels. */
const STRIP_GAP = 7;

/** Bars from the page before, as they are shown above a page. */
interface Strip {
  page: number;
  size: { w: number; h: number };
  scale: number;
  crop: Crop;
  top: number;
  left: number;
  width: number;
  height: number;
}

interface View {
  zoom: number;
  tx: number;
  ty: number;
}

const HOME: View = { zoom: 1, tx: 0, ty: 0 };
/** Each score's zoom and pan, so switching tabs and back finds it as you left it. */
const savedViews = new Map<string, View>();
const MAX_ZOOM = 4;
/** Below this the page springs back to fit. */
const SNAP_ZOOM = 1.06;
/** How far past its limits a pinch may stretch the zoom, in log units: about 25% beyond the maximum, 30% below fit. */
const ZOOM_STRETCH = 0.25;
const ZOOM_SQUASH = 0.35;
const SETTLE_MS = 260;
/** Two taps this close together, in time and place, are a double tap, which zooms to this level. */
const DOUBLE_TAP_MS = 260;
const DOUBLE_TAP_PX = 40;
const DOUBLE_TAP_ZOOM = 2.5;
/** A pan released faster than this (pixels a millisecond) carries on gliding. */
const FLING_SPEED = 0.25;
/** How quickly a glide slows down: its speed falls by e every this many milliseconds. */
const FLING_DECAY_MS = 325;

/** Resistance past an edge: the further you pull, the less it moves, never beyond `size`. */
const rubber = (over: number, size: number) => (1 - 1 / ((over * 0.55) / size + 1)) * size;
const unrubber = (shown: number, size: number) => (size / 0.55) * (1 / (1 - Math.min(shown, size * 0.999) / size) - 1);

/** Let a value run past [lo, hi] with resistance, or undo that to recover the value the finger asked for. */
const band = (v: number, lo: number, hi: number, size: number) => (v < lo ? lo - rubber(lo - v, size) : v > hi ? hi + rubber(v - hi, size) : v);
const unband = (v: number, lo: number, hi: number, size: number) => (v < lo ? lo - unrubber(lo - v, size) : v > hi ? hi + unrubber(v - hi, size) : v);

const bandZoom = (z: number) =>
  z > MAX_ZOOM ? MAX_ZOOM * Math.exp(rubber(Math.log(z / MAX_ZOOM), ZOOM_STRETCH)) : z < 1 ? Math.exp(-rubber(-Math.log(z), ZOOM_SQUASH)) : z;
const unbandZoom = (z: number) =>
  z > MAX_ZOOM ? MAX_ZOOM * Math.exp(unrubber(Math.log(z / MAX_ZOOM), ZOOM_STRETCH)) : z < 1 ? Math.exp(-unrubber(-Math.log(z), ZOOM_SQUASH)) : z;

const zoomStepOf = (zoom: number) => (zoom <= 1.25 ? 1 : zoom <= 2.4 ? 2 : 3);
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
  const halfTurns = useStore((s) => s.settings.halfTurns);
  const paper = usePaper();
  const locked = useStore((s) => s.locked);
  const cropOf = (p: number) => score.pageCrops?.[p] ?? score.crop ?? NO_CROP;
  const turn = useStore((s) => s.turn);

  const frameRef = useRef<HTMLDivElement>(null);
  const spreadRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const boxRef = useRef(box);
  // The zoom and pan live outside React: a gesture moves the page every frame,
  // and re-rendering the viewer that often is what makes zooming stutter.
  // React hears about the view only once it comes to rest.
  const viewRef = useRef<View>(savedViews.get(scoreId) ?? HOME);
  const [zoomed, setZoomed] = useState(false);
  const [zoomStep, setZoomStep] = useState(1);
  const anim = useRef(0);
  const wheelTimer = useRef(0);
  /** Where the fingers last pinched, in the frame: a zoom stretched past the maximum springs back around it. */
  const focus = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const frame = frameRef.current!;
    const observer = new ResizeObserver(() => {
      const w = frame.clientWidth;
      const h = frame.clientHeight;
      boxRef.current = { w, h };
      setBox({ w, h });
      // Keep the zoom level (handy for cropping margins) but stay inside the new frame.
      stopAnim();
      const v = viewRef.current;
      commit({ zoom: v.zoom, tx: Math.min(0, Math.max(w - w * v.zoom, v.tx)), ty: Math.min(0, Math.max(h - h * v.zoom, v.ty)) });
    });
    observer.observe(frame);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(anim.current);
      window.clearTimeout(wheelTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  const cut = score.cutPages;
  // With a play order, the page that follows and the one played before depend on where in the order the reader is.
  const order = useMemo(() => orderOf({ pageCount: count, playOrder: score.playOrder }), [count, score.playOrder]);
  const following = (at: Position) => (order ? pageAfter(order, at, cut) : pageBeside(at.page, 1, count, cut));
  const half = !spread && position.half && following({ ...position, page }) !== null;
  const now: Position = { page, half, step: position.step };
  const shown = spread ? [left, left + 1].filter((p) => p <= count) : [page];
  const turnTo = (dir: 1 | -1) => turnedIn(score, now, dir, spread, halfTurns, carriedFrom(scoreId));
  /** The pages a position puts on screen, without the one that half a turn shows the top of. */
  const onScreen = (at: Position) => (spread ? [at.page - ((at.page - 1) % 2), at.page - ((at.page - 1) % 2) + 1] : [at.page]);
  // Sizes for what is on screen plus what a turn either way would show, so those pages can be drawn ahead.
  const reach = spread ? 2 : 1;
  const needed: number[] = [];
  for (let p = Math.max(1, shown[0] - reach); p <= Math.min(count, shown[shown.length - 1] + reach); p++) needed.push(p);
  // A turn may pass over pages that are cut, and with a play order it may lead anywhere.
  const turns = ([1, -1] as const).flatMap((dir) => turnTo(dir) ?? []);
  for (const to of turns) for (const p of spread ? onScreen(to) : [to.page, following(to)]) if (p && p <= count && !needed.includes(p)) needed.push(p);
  const beyond = half ? following(now) : null;
  if (beyond && !needed.includes(beyond)) needed.push(beyond);
  // The page whose last bars may be brought forward to the top of page p, as a position shows it: the one played before it, unless that is on screen beside it.
  const sourceOf = (p: number, at: Position) => {
    if (order) {
      const brought = broughtForward(order, at, spread, cut);
      return brought && brought.onto === p ? brought.from : null;
    }
    const q = pageBeside(p, -1, count, cut);
    return q === null || (spread && q >= p - ((p - 1) % 2)) ? null : q;
  };
  const sourced = order ? [now, ...turns].flatMap((at) => onScreen(at).map((p) => sourceOf(p, at))) : needed.map((p) => sourceOf(p, now));
  const sources = [...new Set(sourced.filter((q): q is number => q !== null && q <= count))];
  for (const q of sources) if (!needed.includes(q)) needed.push(q);
  const hiddenLayers = layersOf(score).filter((l) => !l.visible).map((l) => l.id).join('|');
  // As text, so the viewer is redrawn when these boxes change and not for every other mark made on those pages.
  const carryKey = useStore((s) => {
    const hidden = new Set(hiddenLayers ? hiddenLayers.split('|') : []);
    return JSON.stringify(sources.map((q) => [q, carriesOn(s.items[pageKey(scoreId, q)], hidden)]));
  });
  const carries = useMemo(() => new Map<number, CarriedBox[]>(JSON.parse(carryKey)), [carryKey]);
  const wantedSources = sources.join();
  useEffect(() => {
    for (const q of wantedSources ? wantedSources.split(',') : []) void useStore.getState().loadItems(scoreId, Number(q));
  }, [scoreId, wantedSources]);
  const { sizes, failed } = usePageSizes(scoreId, needed);

  // ---- Moving the page.

  /** Where the page may sit at a zoom: anywhere that leaves no gap at the edges, or centred when smaller than the frame. */
  const bounds = (zoom: number) => {
    const { w, h } = boxRef.current;
    const x = w - w * zoom;
    const y = h - h * zoom;
    return zoom >= 1 ? { minX: x, maxX: 0, minY: y, maxY: 0 } : { minX: x / 2, maxX: x / 2, minY: y / 2, maxY: y / 2 };
  };

  /** Where the page comes to rest: fitted, or zoomed in with no gap at the edges. */
  const restingOf = (v: View): View => {
    if (v.zoom < SNAP_ZOOM) return HOME;
    let { zoom, tx, ty } = v;
    if (zoom > MAX_ZOOM) {
      // Shrink back around the point the fingers were on, not the corner of the page.
      const f = focus.current ?? { x: boxRef.current.w / 2, y: boxRef.current.h / 2 };
      const ratio = MAX_ZOOM / zoom;
      tx = f.x - (f.x - tx) * ratio;
      ty = f.y - (f.y - ty) * ratio;
      zoom = MAX_ZOOM;
    }
    const b = bounds(zoom);
    return { zoom, tx: Math.min(b.maxX, Math.max(b.minX, tx)), ty: Math.min(b.maxY, Math.max(b.minY, ty)) };
  };

  /** A position the fingers asked for, stretched with resistance where it goes past an edge. */
  const stretch = (zoom: number, tx: number, ty: number): View => {
    const b = bounds(zoom);
    const { w, h } = boxRef.current;
    return { zoom, tx: band(tx, b.minX, b.maxX, w), ty: band(ty, b.minY, b.maxY, h) };
  };

  /** The position the fingers would have asked for to put the page where it is now. */
  const unstretch = (v: View) => {
    const b = bounds(v.zoom);
    const { w, h } = boxRef.current;
    return { tx: unband(v.tx, b.minX, b.maxX, w), ty: unband(v.ty, b.minY, b.maxY, h) };
  };

  const paint = (v: View) => {
    viewRef.current = v;
    const el = spreadRef.current;
    if (el) el.style.transform = `translate(${v.tx}px, ${v.ty}px) scale(${v.zoom})`;
  };

  /** While a gesture runs, keep the page on its own layer so moving it never repaints the music. */
  const moving = (on: boolean) => frameRef.current?.classList.toggle('is-moving', on);

  /** The page has come to rest: draw it sharp for the new zoom and show or hide Fit page. */
  const commit = (v: View) => {
    paint(v);
    if (v.zoom > 1 && !savedViews.has(scoreId) && !useStore.getState().annotating) moment('zoom');
    if (v.zoom > 1) savedViews.set(scoreId, v);
    else savedViews.delete(scoreId);
    moving(false);
    focus.current = null;
    setZoomed(v.zoom > 1);
    setZoomStep(zoomStepOf(v.zoom));
  };

  const stopAnim = () => {
    cancelAnimationFrame(anim.current);
    anim.current = 0;
  };

  /** Glide to a view, slowing as it arrives. */
  const animateTo = (target: View) => {
    stopAnim();
    const from = viewRef.current;
    const still = from.zoom === target.zoom && from.tx === target.tx && from.ty === target.ty;
    if (still || reduceMotion()) return commit(target);
    moving(true);
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / SETTLE_MS);
      const k = 1 - (1 - p) ** 3;
      if (p >= 1) {
        anim.current = 0;
        return commit(target);
      }
      paint({ zoom: from.zoom + (target.zoom - from.zoom) * k, tx: from.tx + (target.tx - from.tx) * k, ty: from.ty + (target.ty - from.ty) * k });
      anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  };

  const settle = () => animateTo(restingOf(viewRef.current));

  /** Carry on panning after a quick release, slowing down, and stop at the edges. */
  const fling = (vx: number, vy: number) => {
    stopAnim();
    if (reduceMotion()) return settle();
    moving(true);
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(32, now - last);
      last = now;
      const v = viewRef.current;
      const b = bounds(v.zoom);
      let tx = v.tx + vx * dt;
      let ty = v.ty + vy * dt;
      if (tx < b.minX || tx > b.maxX) {
        tx = Math.min(b.maxX, Math.max(b.minX, tx));
        vx = 0;
      }
      if (ty < b.minY || ty > b.maxY) {
        ty = Math.min(b.maxY, Math.max(b.minY, ty));
        vy = 0;
      }
      const decay = Math.exp(-dt / FLING_DECAY_MS);
      vx *= decay;
      vy *= decay;
      paint({ zoom: v.zoom, tx, ty });
      if (Math.hypot(vx, vy) > 0.02) anim.current = requestAnimationFrame(step);
      else {
        anim.current = 0;
        commit(viewRef.current);
      }
    };
    anim.current = requestAnimationFrame(step);
  };

  // ---- Two-finger pinch and pan (tracked in the capture phase so it also works over the ink layer).
  const touches = useRef(new Map<number, { x: number; y: number }>());
  /** The pinch so far: where it started, and the view then, as the fingers would have asked for it (before any stretch). */
  const pinch = useRef<{ distance: number; cx: number; cy: number; zoom: number; rawZoom: number; tx: number; ty: number; left: number; top: number } | null>(null);
  const suppressTap = useRef(false);

  // A stylus landing cancels any pinch or pan the resting hand had started.
  useEffect(
    () =>
      gestures.onPenDown(() => {
        const busy = pinch.current || single.current?.moved || anim.current;
        pinch.current = null;
        single.current = null;
        touches.current.clear();
        suppressTap.current = true;
        if (busy) settle();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const startPinch = () => {
    const [a, b] = [...touches.current.values()];
    // Measure the frame once: reading layout on every move, after writing the transform, would force a reflow each frame.
    const rect = frameRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    const raw = unstretch(v);
    pinch.current = {
      distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      cx: (a.x + b.x) / 2 - rect.left,
      cy: (a.y + b.y) / 2 - rect.top,
      zoom: v.zoom,
      rawZoom: unbandZoom(v.zoom),
      tx: raw.tx,
      ty: raw.ty,
      left: rect.left,
      top: rect.top,
    };
  };

  const onPointerDownCapture = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'touch' || gestures.isPalm('touch') || useStore.getState().locked) return;
    // A finger landing catches the page if it is still gliding or springing back.
    stopAnim();
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.current.size === 2) {
      gestures.pinching = true;
      gestures.cancelDrawing();
      single.current = null;
      suppressTap.current = true;
      moving(true);
      startPinch();
    }
  };

  const onPointerMoveCapture = (e: ReactPointerEvent) => {
    const touch = touches.current.get(e.pointerId);
    if (!touch) return;
    touch.x = e.clientX;
    touch.y = e.clientY;
    const start = pinch.current;
    if (!start || touches.current.size < 2) return;
    const [a, b] = [...touches.current.values()];
    const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const cx = (a.x + b.x) / 2 - start.left;
    const cy = (a.y + b.y) / 2 - start.top;
    focus.current = { x: cx, y: cy };
    // Zoom past the limits stretches with resistance, and springs back on release.
    const zoom = bandZoom((start.rawZoom * distance) / start.distance);
    // Keep the point that was under the fingers under them as they move apart and travel.
    const ratio = zoom / start.zoom;
    paint(stretch(zoom, cx - (start.cx - start.tx) * ratio, cy - (start.cy - start.ty) * ratio));
  };

  const onPointerEndCapture = (e: ReactPointerEvent) => {
    if (!touches.current.delete(e.pointerId)) return;
    if (pinch.current && touches.current.size < 2) {
      pinch.current = null;
      gestures.lastPinchAt = performance.now();
      const [rest] = [...touches.current.entries()];
      if (rest && e.type !== 'pointercancel' && viewRef.current.zoom > 1) {
        // One finger lifted: the other carries on panning, rather than the page freezing under it.
        const [id, at] = rest;
        single.current = { id, x: at.x, y: at.y, at: performance.now(), view: viewRef.current, moved: true, size: 0, px: at.x, py: at.y, samples: [] };
      } else settle();
    }
    if (touches.current.size === 0) gestures.pinching = false;
  };

  // ---- One finger (or the mouse): pan when zoomed in, swipe to turn otherwise.
  const single = useRef<{
    id: number;
    x: number;
    y: number;
    at: number;
    view: View;
    moved: boolean;
    /** The widest the contact has been. Read while it is down: a lifting finger no longer reports it. */
    size: number;
    /** Where the pan is measured from: the point where the finger passed the slop, so the page does not jump to catch up. */
    px: number;
    py: number;
    /** Recent positions, to tell how fast the page was moving when let go. */
    samples: { t: number; x: number; y: number }[];
  } | null>(null);

  const onPointerDown = (e: ReactPointerEvent) => {
    if (gestures.pinching || gestures.isPalm(e.pointerType)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    stopAnim();
    suppressTap.current = false;
    single.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), view: viewRef.current, moved: false, size: Math.max(e.width, e.height), px: 0, py: 0, samples: [] };
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const s = single.current;
    if (!s || s.id !== e.pointerId) return;
    s.size = Math.max(s.size, e.width, e.height);
    if (!s.moved && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) {
      s.moved = true;
      s.px = e.clientX;
      s.py = e.clientY;
      s.view = viewRef.current;
    }
    if (!s.moved || s.view.zoom <= 1 || useStore.getState().locked) return;
    moving(true);
    const now = performance.now();
    s.samples.push({ t: now, x: e.clientX, y: e.clientY });
    while (s.samples.length > 2 && now - s.samples[0].t > 100) s.samples.shift();
    const raw = unstretch(s.view);
    paint(stretch(s.view.zoom, raw.tx + e.clientX - s.px, raw.ty + e.clientY - s.py));
  };

  /** A pan has ended: glide on if it was let go quickly, otherwise come to rest. */
  const endPan = (s: NonNullable<typeof single.current>) => {
    const v = viewRef.current;
    const rest = restingOf(v);
    const first = s.samples[0];
    const last = s.samples[s.samples.length - 1];
    const dt = first && last ? last.t - first.t : 0;
    const recent = last && performance.now() - last.t < 60;
    const inside = rest.zoom === v.zoom && rest.tx === v.tx && rest.ty === v.ty;
    if (inside && recent && dt > 0) {
      const vx = (last.x - first.x) / dt;
      const vy = (last.y - first.y) / dt;
      if (Math.hypot(vx, vy) > FLING_SPEED) return fling(vx, vy);
    }
    animateTo(rest);
  };

  const onPointerCancel = (e: ReactPointerEvent) => {
    const s = single.current;
    if (!s || s.id !== e.pointerId) return;
    single.current = null;
    if (s.moved) settle();
  };

  const onPointerUp = (e: ReactPointerEvent) => {
    const s = single.current;
    if (!s || s.id !== e.pointerId) return;
    single.current = null;
    if (s.moved && s.view.zoom > 1) return endPan(s);
    // A finger that caught a glide or a spring-back may have left the page past an edge; let it come to rest.
    settle();
    const quick = performance.now() - s.at < 700;
    if (!s.moved) {
      // A tap. (Handled here, not on "click": browsers swallow the click that follows a quick swipe.)
      // While annotating in stylus-only mode only a deliberate fingertip tap counts, so a resting palm cannot flip the page.
      const st = useStore.getState();
      const palmSafe = e.pointerType === 'touch' && st.annotating && st.settings.stylusOnly && !gestures.isFingertip(s.size, performance.now() - s.at);
      if (quick && !palmSafe && !suppressTap.current && !gestures.consumed.has(e.nativeEvent)) tap(e.clientX, e.clientY);
      return;
    }
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (s.view.zoom === 1 && quick && Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.5) turn(dx < 0 ? 1 : -1);
  };

  // Taps: left and right edges turn the page, the middle shows or hides the bars.
  // Two quick taps in the middle zoom in on that spot, or back out to the whole page.
  const middleTap = useRef<{ timer: number; x: number; y: number; undo: boolean | null }>({ timer: 0, x: 0, y: 0, undo: null });
  useEffect(() => () => window.clearTimeout(middleTap.current.timer), []);
  const tap = (clientX: number, clientY: number) => {
    const rect = frameRef.current!.getBoundingClientRect();
    const fraction = (clientX - rect.left) / rect.width;
    if (fraction < 0.22) turn(-1);
    else if (fraction > 0.78) turn(1);
    else {
      const s = useStore.getState();
      if (s.locked) s.showToast('Performance lock is on. Press and hold the lock button to unlock.');
      else if (!s.annotating && !s.pendingLink) {
        const last = middleTap.current;
        if (last.timer && Math.hypot(clientX - last.x, clientY - last.y) < DOUBLE_TAP_PX) {
          window.clearTimeout(last.timer);
          last.timer = 0;
          // The first tap already showed or hid the bars; a double tap leaves them as they were.
          if (last.undo !== null) s.setBarsVisible(last.undo);
          const x = clientX - rect.left;
          const y = clientY - rect.top;
          animateTo(viewRef.current.zoom > 1 ? HOME : restingOf({ zoom: DOUBLE_TAP_ZOOM, tx: x - x * DOUBLE_TAP_ZOOM, ty: y - y * DOUBLE_TAP_ZOOM }));
          return;
        }
        // Bars that float over the page answer at once. Bars that take room wait a moment for a
        // second tap: showing them at once would resize the page under the zoom.
        window.clearTimeout(last.timer);
        const atOnce = s.settings.autoHideBars && !underBars(clientY);
        if (atOnce) s.setBarsVisible(!s.barsVisible);
        middleTap.current = {
          x: clientX,
          y: clientY,
          undo: atOnce ? s.barsVisible : null,
          timer: window.setTimeout(() => {
            middleTap.current.timer = 0;
            const now = useStore.getState();
            if (!atOnce) now.setBarsVisible(!now.barsVisible);
          }, DOUBLE_TAP_MS),
        };
      }
    }
  };

  // Ctrl + wheel, which is also what a trackpad pinch sends. It arrives in small steps, so
  // follow each one straight away and only snap back to fit once the steps stop.
  const onWheel = (e: ReactWheelEvent) => {
    if (!e.ctrlKey || useStore.getState().locked) return;
    stopAnim();
    const rect = frameRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    const zoom = Math.max(1, Math.min(MAX_ZOOM, v.zoom * Math.exp(-e.deltaY / 240)));
    const ratio = zoom / v.zoom;
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const b = bounds(zoom);
    moving(true);
    paint({
      zoom,
      tx: Math.min(b.maxX, Math.max(b.minX, cx - (cx - v.tx) * ratio)),
      ty: Math.min(b.maxY, Math.max(b.minY, cy - (cy - v.ty) * ratio)),
    });
    window.clearTimeout(wheelTimer.current);
    wheelTimer.current = window.setTimeout(settle, 160);
  };

  const slot = spread ? box.w / 2 : box.w;
  const dpr = window.devicePixelRatio || 1;
  const pixelScale = dpr * zoomStep;
  const fit = (p: number, at: Position = now) => {
    const size = sizes[p];
    if (!size || !box.w) return null;
    const crop = cropOf(p);
    const cw = size.w * (1 - crop.left - crop.right);
    const ch = size.h * (1 - crop.top - crop.bottom);
    // Bars brought forward from the page before go above this one, at the size they have on their own page. The page gives up the room.
    const q = sourceOf(p, at);
    const from = q !== null && sizes[q] ? { page: q, size: sizes[q], crop: cropOf(q), boxes: carries.get(q) ?? [] } : null;
    const ratio = from ? cw / (from.size.w * (1 - from.crop.left - from.crop.right)) : 1;
    const boxes = from?.boxes ?? [];
    const gaps = boxes.length * STRIP_GAP;
    const scale = Math.min(slot / cw, (box.h - gaps) / (ch + boxes.reduce((sum, b) => sum + b.h, 0) * ratio));
    let top = 0;
    const strips: Strip[] = boxes.map((b) => {
      const s = scale * ratio;
      const width = Math.min(cw * scale, b.w * s);
      const strip = {
        page: from!.page,
        size: from!.size,
        scale: s,
        crop: { left: b.x / from!.size.w, top: b.y / from!.size.h, right: 0, bottom: 0 },
        top,
        // Where they are on their own page, so the eye finds the end of a line at the end of a line.
        left: Math.max(0, Math.min(cw * scale - width, (b.x - from!.crop.left * from!.size.w) * s)),
        width,
        height: b.h * s,
      };
      top += strip.height + STRIP_GAP;
      return strip;
    });
    return { size, scale, width: cw * scale, height: top + ch * scale, strips, pageTop: top, pageHeight: ch * scale };
  };

  /** A page in its leaf, under any bars brought forward to it. */
  const leafOf = (p: number, f: NonNullable<ReturnType<typeof fit>>) => {
    const main = <CroppedPage scoreId={scoreId} page={p} pt={f.size} scale={f.scale} crop={cropOf(p)} pixelScale={pixelScale} />;
    if (!f.strips.length) return main;
    return (
      <>
        {f.strips.map((s, i) => (
          <div key={i} className="carried" style={{ top: s.top, left: s.left, width: s.width, height: s.height }}>
            <CroppedPage scoreId={scoreId} page={s.page} pt={s.size} scale={s.scale} crop={s.crop} pixelScale={pixelScale} />
          </div>
        ))}
        <div className="carried-rule" style={{ top: f.pageTop - STRIP_GAP / 2 }} />
        <div className="leaf-page" style={{ top: f.pageTop, width: f.width, height: f.pageHeight }}>
          {main}
        </div>
      </>
    );
  };

  /** The pages a position puts on screen, each at the size it is drawn there. */
  const pagesAt = (at: Position): { page: number; size: { w: number; h: number }; scale: number }[] => {
    const p = Math.min(at.page, count);
    // After the pages themselves: the pages that bars are brought forward from, at the size those bars are shown.
    const withStrips = (f: NonNullable<ReturnType<typeof fit>>) => f.strips.slice(0, 1).map((s) => ({ page: s.page, size: s.size, scale: s.scale }));
    if (spread) {
      const first = p - ((p - 1) % 2);
      const fitted = [first, first + 1].flatMap((n) => (n <= count && fit(n, at)) || []);
      return [...fitted.map((f, i) => ({ page: first + i, size: f.size, scale: f.scale })), ...fitted.flatMap(withStrips)];
    }
    const current = fit(p, at);
    if (!current) return [];
    const pages = [{ page: p, size: current.size, scale: current.scale }];
    // Half-page turn: the next page shows through at the width of this one.
    const after = following({ ...at, page: p });
    const next = after && sizes[after];
    if (at.half && next) pages.push({ page: after, size: next, scale: current.scale * (current.size.w / next.w) });
    return [...pages, ...withStrips(current)];
  };

  // Draw the pages a turn would show before it happens, so the turn itself is instant.
  // Forward first, as the likelier turn. Not while zoomed in: those pages are too large to keep.
  useEffect(() => {
    if (!box.w || zoomStep !== 1) return;
    const withdraw: (() => void)[] = [];
    for (const dir of [1, -1] as const) {
      const to = turnTo(dir);
      for (const next of to ? pagesAt(to) : []) {
        const spec: PageSpec = { scoreId, page: next.page, pt: next.size, width: next.size.w * next.scale, pixelScale: dpr };
        withdraw.push(drawAhead(spec, dir === 1));
        // Its markings too, so the page arrives with them on it.
        void useStore
          .getState()
          .loadItems(scoreId, next.page)
          .then(() => warmInk(useStore.getState().items[pageKey(scoreId, next.page)] ?? []));
      }
    }
    return () => withdraw.forEach((stop) => stop());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scoreId, page, half, position.step, order, count, spread, halfTurns, box.w, box.h, sizes, score.crop, score.pageCrops, cut, carries, zoomStep, dpr]);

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
      onPointerCancel={onPointerCancel}
      onWheel={onWheel}
    >
      {failed && <p className="viewer-message">{failed}</p>}
      <div className="spread" ref={spreadRef}>
        {half
          ? (() => {
              const current = fit(page);
              const [, next] = pagesAt(now);
              if (!current) return null;
              return (
                <div className="leaf" style={{ width: current.width, height: current.height }}>
                  {leafOf(page, current)}
                  {next && (
                    <div className="leaf-next">
                      <CroppedPage scoreId={scoreId} page={next.page} pt={next.size} scale={next.scale} crop={cropOf(next.page)} pixelScale={pixelScale} />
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
                  {leafOf(p, fitted)}
                </div>
              ) : null;
            })}
      </div>
      {zoomed && !locked && (
        <button
          className="zoom-reset"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => animateTo(HOME)}
        >
          Fit page
        </button>
      )}
    </div>
  );
}
