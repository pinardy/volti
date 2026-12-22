import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { typed } from '../forms';
import { gestures } from '../gestures';
import { bounds, eraseFromStroke, hits, textWidth, recogniseShape, stretchShape, type Recognised, inkOutline, itemsInLasso, pathD, polygonD, polylineD, shapePoints, unionBounds, type Box } from '../geometry';
import { rebase } from '../merge';
import { loadDoc } from '../pdf';
import { nextLabel, placeName } from '../places';
import { carriesOn } from '../carry';
import { ERASER_RADII, HIGHLIGHT_WIDTHS, MEDIUM, NOTE_SIZE, PEN_WIDTHS, STAMP_SIZES, TEXT_SIZES, moveItem, pageBeside, pageKey, scaleItem, useStore } from '../store';
import { DEFAULT_LAYER, layerOf, layersOf, scaleMarks, uid, wholeCut, type Flag, type ImageItem, type Item, type JumpLink, type Place, type StrokeItem } from '../types';
import { Icon } from './Icon';
import { ItemView, isHighlight } from './Ink';

const NO_ITEMS: Item[] = [];
const NO_LINKS: JumpLink[] = [];
const NO_HIDDEN: ReadonlySet<string> = new Set();
const NO_PLACES: Place[] = [];
const NO_FLAGS: Flag[] = [];

type Gesture =
  /** still: where the pointer last came to rest, on screen. snap: held still at the end of a shape, which made it a clean one; x and y are where the pen was then. */
  | { kind: 'draw'; pointerId: number; points: number[]; pressure: number[] | null; width: number; still: { x: number; y: number }; snap: { shape: Recognised; x: number; y: number } | null }
  /** byButton: started by holding the stylus side button, so letting go of it goes back to drawing. */
  | { kind: 'erase'; pointerId: number; part: boolean; from: Item[]; working: Item[]; changed: boolean; byButton: boolean }
  | { kind: 'shape'; pointerId: number; x0: number; y0: number; points: number[] }
  | { kind: 'lasso'; pointerId: number; points: number[] }
  /** What the box is for: copying the bars, greying them out, or carrying them over to the next page. */
  | { kind: 'snip'; use: 'snip' | 'cut' | 'carry'; pointerId: number; x0: number; y0: number; x1: number; y1: number }
  /** grabbed: picked up by holding the pen on it, so it is let go of (unselected) when the pen lifts. */
  | { kind: 'move'; pointerId: number; ids: string[]; x0: number; y0: number; dx: number; dy: number; grabbed?: boolean }
  | { kind: 'scale'; pointerId: number; ids: string[]; box: Box; k: number };

interface Editor {
  id: string | null;
  x: number;
  y: number;
  text: string;
  size: number;
  color: string;
}

interface Props {
  scoreId: string;
  page: number;
  pt: { w: number; h: number };
  /** CSS pixels per PDF point at zoom 1. */
  cssScale: number;
}

/** Holding the pen still this long at the end of a line, arrow, box or circle makes it a clean one. */
const HOLD_MS = 600;
/** Holding the pen still this long on a marking, before drawing anything, picks it up to move it. */
const GRAB_MS = 450;
/** Holding a finger still this long on the page, while reading, flags the spot. */
const FLAG_MS = 600;
/** Not this close to the sides of the screen, where a thumb holding the tablet rests, nor with more than a fingertip. */
const FLAG_EDGE = 28;
const FLAG_CONTACT = 80;
/** A cut wider and taller than this share of the page is the whole page. */
const WHOLE = { w: 0.75, h: 0.88 };

/** True when the stylus side button is held, or the stylus is turned over to its eraser end. */
const penEraserButton = (e: { pointerType: string; buttons: number }) => e.pointerType === 'pen' && (e.buttons & 2 || e.buttons & 32) !== 0;

/** Copy a rectangle of the printed page as a sharp picture. */
async function snipPage(scoreId: string, page: number, box: Box): Promise<string> {
  const pdfPage = await (await loadDoc(scoreId)).getPage(page);
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  const scale = Math.max(1.5, Math.min(4, 1800 / Math.max(w, h)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const viewport = pdfPage.getViewport({ scale });
  await pdfPage.render({ canvas, viewport, transform: [1, 0, 0, 1, -box.x0 * scale, -box.y0 * scale] }).promise;
  const url = canvas.toDataURL('image/png');
  canvas.width = canvas.height = 0;
  return url;
}

/** What the tool in hand would leave on the page, drawn around (0, 0): a dot as wide as the line, the stamp itself, or the eraser's reach. */
function HoverMark({ markScale }: { markScale: number }) {
  const tool = useStore((s) => (s.penErasing ? 'eraser' : s.tool));
  const sizes = useStore((s) => s.sizes);
  const opacities = useStore((s) => s.opacities);
  const inkColor = useStore((s) => s.inkColor);
  const highlightColor = useStore((s) => s.highlightColor);
  const stampKind = useStore((s) => s.stampKind);
  const customStamps = useStore((s) => s.customStamps);
  const part = useStore((s) => s.eraserMode === 'part');
  if (tool === 'pen' || tool === 'shape') return <circle r={PEN_WIDTHS[sizes[tool]] / 2} fill={inkColor} opacity={opacities[tool]} />;
  if (tool === 'highlighter') return <circle r={HIGHLIGHT_WIDTHS[sizes.highlighter] / 2} fill={highlightColor} opacity={0.55 * opacities.highlighter} />;
  if (tool === 'eraser') return <circle className="eraser-reach" r={ERASER_RADII[sizes.eraser] * (part ? 2 / 3 : 1)} />;
  if (tool === 'note') return <g opacity={0.6}><ItemView item={{ id: 'hover', type: 'note', x: 0, y: 0, size: NOTE_SIZE * markScale, text: '' }} /></g>;
  if (tool !== 'stamp') return null;
  const size = STAMP_SIZES[sizes.stamp] * markScale;
  const custom = customStamps.find((c) => `custom:${c.id}` === stampKind);
  return (
    <g opacity={0.5}>
      {custom ? (
        custom.items.map((i) => <ItemView key={i.id} item={scaleItem(i, size / STAMP_SIZES[MEDIUM], 0, 0)} />)
      ) : (
        <ItemView item={{ id: 'hover', type: 'stamp', kind: stampKind, x: 0, y: 0, size, color: inkColor }} />
      )}
    </g>
  );
}

export const AnnotationLayer = memo(function AnnotationLayer({ scoreId, page, pt, cssScale }: Props) {
  const key = pageKey(scoreId, page);
  const allItems = useStore((s) => s.items[key]) ?? NO_ITEMS;
  // Markings on hidden layers are neither shown nor touched by any tool.
  const hiddenKey = useStore((s) => {
    const score = s.scores[scoreId];
    return score ? layersOf(score).filter((l) => !l.visible).map((l) => l.id).join('|') : '';
  });
  // Every tool works on the markings as shown, with stamps and text at this score's marking size.
  const markScale = useStore((s) => s.scores[scoreId]?.markScale ?? 1);
  const items = useMemo(() => {
    const hidden = new Set(hiddenKey ? hiddenKey.split('|') : []);
    return scaleMarks(hidden.size ? allItems.filter((i) => !hidden.has(layerOf(i))) : allItems, markScale);
  }, [allItems, hiddenKey, markScale]);
  const links = useStore((s) => s.scores[scoreId]?.links) ?? NO_LINKS;
  const places = useStore((s) => s.scores[scoreId]?.places) ?? NO_PLACES;
  const flags = useStore((s) => s.scores[scoreId]?.flags) ?? NO_FLAGS;
  const pageCut = useStore((s) => !!s.scores[scoreId]?.cutPages?.includes(page));
  const locked = useStore((s) => s.locked);
  const flash = useStore((s) => s.flash);
  const pendingLink = useStore((s) => s.pendingLink);
  const annotating = useStore((s) => s.annotating);
  const tool = useStore((s) => s.tool);
  const selection = useStore((s) => (s.selection && s.selection.scoreId === scoreId && s.selection.page === page ? s.selection : null));

  const svgRef = useRef<SVGSVGElement>(null);
  const liveRef = useRef<SVGPathElement>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  /** Every marking on the page, hidden layers included: what gets saved. */
  const allRef = useRef(allItems);
  allRef.current = allItems;
  const linksRef = useRef(links);
  linksRef.current = links;
  const gesture = useRef<Gesture | null>(null);
  /** A press that has not turned into a gesture: it may end as a tap. */
  const press = useRef<{ pointerId: number; x: number; y: number; at: number } | null>(null);
  /** The text editor was open when this press began: the tap closes it rather than starting another. */
  const closingEditor = useRef(false);
  /** A touch that stylus-only mode kept away from the ink. */
  const blockedTouch = useRef<number | null>(null);

  const [live, setLive] = useState<{ tool: 'pen' | 'highlighter'; color: string; width: number; opacity: number; filled: boolean; d: string } | null>(null);
  const [working, setWorking] = useState<Item[] | null>(null);
  const [overlay, setOverlay] = useState<{ kind: 'shape' | 'lasso' | 'snip'; d: string; color?: string; width?: number; opacity?: number } | null>(null);
  /** Where the eraser is and how far it reaches, in page points, while erasing. */
  const [reach, setReach] = useState<{ x: number; y: number; r: number } | null>(null);
  const [transform, setTransform] = useState<{ ids: string[]; dx: number; dy: number; k: number; box?: Box } | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  /** The bar or letter being named. */
  const [placing, setPlacing] = useState<Place | null>(null);
  const placeInput = useRef<HTMLInputElement>(null);
  const [naming, setNaming] = useState(false);
  const selectedIds = selection?.ids.join();
  useEffect(() => setNaming(false), [selectedIds]);

  // Load the page's markings, and load them again after a restore, import or layer delete clears them.
  const loaded = useStore((s) => key in s.items);
  useEffect(() => {
    if (!loaded) void useStore.getState().loadItems(scoreId, page);
  }, [scoreId, page, loaded]);

  // A two-finger pinch starting mid-stroke throws the stroke away.
  const dropRef = useRef<() => void>(() => {});
  useEffect(() => gestures.onCancelDrawing(() => dropRef.current()), []);

  /**
   * Save the page from an edited list of the visible markings, keeping hidden ones as they are. `from` is the list
   * as it was when the edit began: markings may have come in since, from storage or from another window.
   */
  const commit = (edited: Item[], from = itemsRef.current) => {
    const visible = rebase(itemsRef.current, from, edited);
    const shownIds = new Set(itemsRef.current.map((i) => i.id));
    const kept = allRef.current.filter((i) => !shownIds.has(i.id));
    // Back to saved sizes: the marking size is applied only when drawing.
    const all = [...kept, ...scaleMarks(visible, 1 / markScale)];
    useStore.getState().commitItems(scoreId, page, all, allRef.current);
    // Keep the refs current before the next render: the side button can switch tools within one stroke.
    itemsRef.current = visible;
    allRef.current = all;
  };

  /** Show the eraser as active in the toolbar while the stylus side button is held. */
  const syncPenErasing = (held: boolean) => {
    if (useStore.getState().penErasing !== held) useStore.setState({ penErasing: held });
  };

  const startDraw = (tool: 'pen' | 'highlighter', e: { pointerId: number; pointerType: string; pressure: number; clientX: number; clientY: number }): Extract<Gesture, { kind: 'draw' }> => {
    const s = useStore.getState();
    const p = toPage(e);
    const highlighter = tool === 'highlighter';
    const pressured = !highlighter && e.pointerType === 'pen';
    const width = highlighter ? HIGHLIGHT_WIDTHS[s.sizes.highlighter] : PEN_WIDTHS[s.sizes.pen];
    setLive({
      tool,
      color: highlighter ? s.highlightColor : s.inkColor,
      width,
      opacity: s.opacities[tool],
      filled: pressured,
      d: '',
    });
    return { kind: 'draw', pointerId: e.pointerId, points: [p.x, p.y], pressure: pressured ? [Math.max(0.05, e.pressure || 0.5)] : null, width, still: { x: e.clientX, y: e.clientY }, snap: null };
  };

  /**
   * Draw a line, an arrow, a box or a circle, hold still, and it becomes a clean one without changing tool.
   * Only a stroke that is clearly one of these, so a slur or a letter is left as drawn. From then on the
   * pen moves the end of the line or arrow, or sizes the box or circle, until it lifts.
   */
  const holdTimer = useRef(0);
  const tidy = (g: Extract<Gesture, { kind: 'draw' }>) => {
    if (gesture.current !== g || g.snap || !svgRef.current) return;
    const shape = recogniseShape(g.points, pt.w / svgRef.current.getBoundingClientRect().width);
    if (!shape) return;
    const x = g.points[g.points.length - 2];
    const y = g.points[g.points.length - 1];
    g.snap = { shape, x, y };
    g.pressure = null;
    g.points = stretchShape(shape, x, y, x, y);
    setLive((now) => now && { ...now, filled: false, d: polylineD(g.points) });
  };
  useEffect(() => () => window.clearTimeout(holdTimer.current), []);

  /**
   * Press and hold on a marking with the pen or highlighter, and it is picked up: drag it where it
   * belongs and lift, without going to Select and back. Only a pen that has not drawn anything yet,
   * so a slow start to a stroke over existing ink still draws.
   */
  const grabTimer = useRef(0);
  const grab = (g: Extract<Gesture, { kind: 'draw' }>) => {
    if (gesture.current !== g || g.snap || !svgRef.current) return;
    const perPx = pt.w / svgRef.current.getBoundingClientRect().width;
    const [x0, y0] = g.points;
    for (let i = 2; i < g.points.length; i += 2) if (Math.hypot(g.points[i] - x0, g.points[i + 1] - y0) > 4 * perPx) return;
    const hit = [...itemsRef.current].reverse().find((item) => hits(item, x0, y0, 6 * perPx));
    if (!hit) return;
    window.clearTimeout(holdTimer.current);
    setLive(null);
    useStore.getState().setSelection({ scoreId, page, ids: [hit.id] });
    gesture.current = { kind: 'move', pointerId: g.pointerId, ids: [hit.id], x0, y0, dx: 0, dy: 0, grabbed: true };
  };
  useEffect(() => () => window.clearTimeout(grabTimer.current), []);

  // The line being drawn is redrawn once a frame, however many times the stylus reports in between:
  // working out its outline again for every report would be several times the work for nothing more on screen.
  const liveFrame = useRef(0);
  const paintLive = () => {
    liveFrame.current = 0;
    const g = gesture.current;
    if (g?.kind !== 'draw') return;
    liveRef.current?.setAttribute('d', g.snap ? polylineD(g.points) : g.pressure ? polygonD(inkOutline(g.points, g.pressure, g.width)) : pathD(g.points));
  };
  useEffect(() => () => cancelAnimationFrame(liveFrame.current), []);

  const startErase = (e: { pointerId: number; clientX: number; clientY: number }, byButton: boolean): Gesture => {
    const g: Gesture = { kind: 'erase', pointerId: e.pointerId, part: useStore.getState().eraserMode === 'part', from: itemsRef.current, working: itemsRef.current, changed: false, byButton };
    eraseAt(g, e);
    return g;
  };

  /** Save a finished pen or highlighter stroke. */
  const finishDraw = (g: Extract<Gesture, { kind: 'draw' }>) => {
    if (!live) return;
    const round = (n: number) => Math.round(n * 100) / 100;
    const stroke: StrokeItem = tag({ id: uid(), type: 'stroke', tool: live.tool, color: live.color, width: live.width, points: g.points.map(round), ...(g.snap ? { straight: true } : {}), ...(live.opacity < 1 ? { opacity: live.opacity } : {}) });
    // Keep pressure only when it actually varied (some styluses report a constant value).
    if (g.pressure && Math.max(...g.pressure) - Math.min(...g.pressure) > 0.04) stroke.pressure = g.pressure.map(round);
    commit([...itemsRef.current, stroke]);
  };

  /** Put a new marking on the active layer, showing that layer if it was hidden. */
  const tag = <T extends Item>(item: T): T => {
    const s = useStore.getState();
    const score = s.scores[scoreId];
    const layer = score?.activeLayer ?? DEFAULT_LAYER;
    if (score && layersOf(score).find((l) => l.id === layer)?.visible === false) s.setLayerVisible(scoreId, layer, true);
    return { ...item, layer };
  };

  const toPage = (e: { clientX: number; clientY: number }) => {
    const rect = svgRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * pt.w, y: ((e.clientY - rect.top) / rect.height) * pt.h, perPx: pt.w / rect.width };
  };

  const linkAt = (p: { x: number; y: number; perPx: number }) => {
    const reach = Math.max(16, 22 * p.perPx);
    return linksRef.current.find((link) => link.from.page === page && Math.hypot(p.x - link.from.x, p.y - link.from.y) <= reach);
  };

  const flagAt = (p: { x: number; y: number; perPx: number }) => flags.find((f) => f.page === page && !f.done && Math.hypot(p.x - f.x - 4, p.y - f.y + 8) <= Math.max(14, 20 * p.perPx));

  /** Keep what was typed for the bar or letter being named, and close its box. */
  const savePlace = () => {
    if (placing && placeInput.current) useStore.getState().putPlace(scoreId, { ...placing, label: placeInput.current.value });
    setPlacing(null);
  };
  useEffect(() => {
    if (!annotating || tool !== 'place') setPlacing(null);
  }, [annotating, tool]);

  // Press and hold a finger on the spot that went wrong, and it is flagged: no bars, no tools, no stylus.
  const flagTimer = useRef(0);
  const flagged = useRef<number | null>(null);
  const holdToFlag = (e: ReactPointerEvent) => {
    window.clearTimeout(flagTimer.current);
    const at = { clientX: e.clientX, clientY: e.clientY };
    const { pointerId } = e;
    if (Math.max(e.width, e.height) > FLAG_CONTACT || at.clientX < FLAG_EDGE || at.clientX > window.innerWidth - FLAG_EDGE) return;
    flagTimer.current = window.setTimeout(() => {
      if (press.current?.pointerId !== pointerId || gestures.pinching || !svgRef.current) return;
      press.current = null;
      flagged.current = pointerId;
      const p = toPage(at);
      navigator.vibrate?.(15);
      useStore.getState().addFlag(scoreId, { page, x: p.x, y: p.y });
    }, FLAG_MS);
  };
  useEffect(() => () => window.clearTimeout(flagTimer.current), []);

  /** Open the words that go with a flag. */
  const openFlag = (flag: Flag) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const k = rect.width / pt.w;
    const x = rect.left + flag.x * k;
    const y = rect.top + flag.y * k;
    useStore.getState().setOpenNote({ kind: 'flag', scoreId, page, id: flag.id, x: flag.x, y: flag.y, anchor: { left: x, top: y - 18 * k, right: x + 12 * k, bottom: y } });
  };

  const noteAt = (p: { x: number; y: number; perPx: number }) => [...itemsRef.current].reverse().find((item) => item.type === 'note' && hits(item, p.x, p.y, 8 * p.perPx));

  /** Unfold a note, or start a new one at this spot. Its card (NoteCard) hangs from the icon. */
  const openNote = (p: { x: number; y: number }, id: string | null) => {
    const item = id ? itemsRef.current.find((i) => i.id === id) : undefined;
    const b = item ? bounds(item) : { x0: p.x - NOTE_SIZE / 2, y0: p.y - NOTE_SIZE / 2, x1: p.x + NOTE_SIZE / 2, y1: p.y + NOTE_SIZE / 2 };
    const rect = svgRef.current!.getBoundingClientRect();
    const k = rect.width / pt.w;
    useStore.getState().setOpenNote({ kind: 'note', scoreId, page, id, x: p.x, y: p.y, anchor: { left: rect.left + b.x0 * k, top: rect.top + b.y0 * k, right: rect.left + b.x1 * k, bottom: rect.top + b.y1 * k } });
  };

  const eraseAt = (g: Extract<Gesture, { kind: 'erase' }>, e: { clientX: number; clientY: number }) => {
    const p = toPage(e);
    const reach = ERASER_RADII[useStore.getState().sizes.eraser];
    const radius = (g.part ? (reach * 2) / 3 : reach) * p.perPx;
    setReach({ x: p.x, y: p.y, r: radius });
    const next: Item[] = [];
    let changed = false;
    for (const item of g.working) {
      if (g.part && item.type === 'stroke') {
        const pieces = eraseFromStroke(item, p.x, p.y, radius, uid);
        if (pieces) {
          next.push(...pieces);
          changed = true;
        } else next.push(item);
      } else if (hits(item, p.x, p.y, radius)) changed = true;
      else next.push(item);
    }
    if (changed) {
      g.working = next;
      g.changed = true;
      setWorking(next);
    }
    const link = linkAt(p);
    if (link) useStore.getState().removeLink(scoreId, link.id);
  };

  /**
   * Taps are recognised on pointer-up rather than on "click": browsers swallow
   * the click that follows a quick swipe, which would make page turns feel flaky.
   * Returns true when the tap was used here (so the viewer must not turn the page).
   */
  const handleTap = (p: { x: number; y: number; perPx: number }) => {
    const s = useStore.getState();
    if (s.pendingLink) {
      s.completeLink({ page, x: p.x, y: p.y });
      return true;
    }
    const link = linkAt(p);
    if (link) {
      if (s.annotating && s.tool === 'eraser') s.removeLink(scoreId, link.id);
      else s.followLink(scoreId, link);
      return true;
    }
    const note = noteAt(p);
    if (note && !s.locked && (!s.annotating || s.tool === 'note')) {
      openNote(p, note.id);
      return true;
    }
    const flag = flagAt(p);
    if (flag && !s.annotating && !s.locked) {
      openFlag(flag);
      return true;
    }
    if (!s.annotating) return false;
    if (s.tool === 'place') {
      // A tap beside a box that is open keeps what is in it and starts the next, so a whole score is marked in one go.
      savePlace();
      const all = useStore.getState().scores[scoreId]?.places ?? NO_PLACES;
      const hit = all.find((x) => x.page === page && x.id !== placing?.id && Math.hypot(p.x - x.x, p.y - x.y) <= Math.max(14, 20 * p.perPx));
      setPlacing(hit ?? { id: uid(), page, x: p.x, y: p.y, label: nextLabel(all, { page, x: p.x, y: p.y }) });
      return true;
    }
    if (s.tool === 'note') {
      openNote(p, null);
      return true;
    }
    if (s.tool === 'select') {
      const hit = [...itemsRef.current].reverse().find((item) => hits(item, p.x, p.y, 5 * p.perPx));
      s.setSelection(hit ? { scoreId, page, ids: [hit.id] } : null);
      return true;
    }
    if (s.tool === 'text') {
      if (closingEditor.current) return true;
      const hit = [...itemsRef.current].reverse().find((item) => item.type === 'text' && hits(item, p.x, p.y, 4 * p.perPx));
      if (hit && hit.type === 'text') setEditor({ id: hit.id, x: hit.x, y: hit.y, text: hit.text, size: hit.size, color: hit.color });
      else setEditor({ id: null, x: p.x, y: p.y, text: '', size: TEXT_SIZES[s.sizes.text] * markScale, color: s.inkColor });
      return true;
    }
    if (s.tool === 'stamp') {
      if (s.stampKind.startsWith('custom:')) {
        // A saved drawing: place a copy of its markings centred on the tap, scaled with the size buttons.
        const custom = s.customStamps.find((c) => `custom:${c.id}` === s.stampKind);
        if (!custom) return true;
        const k = (STAMP_SIZES[s.sizes.stamp] / STAMP_SIZES[MEDIUM]) * markScale;
        const placed = custom.items.map((i) => tag({ ...moveItem(scaleItem(i, k, 0, 0), p.x, p.y), id: uid() }));
        commit([...itemsRef.current, ...placed]);
        return true;
      }
      const stamp: Item = tag({ id: uid(), type: 'stamp', kind: s.stampKind, x: p.x, y: p.y, size: STAMP_SIZES[s.sizes.stamp] * markScale, color: s.inkColor });
      commit([...itemsRef.current, stamp]);
      return true;
    }
    if (s.tool === 'link') {
      s.startLink({ page, x: p.x, y: p.y });
      return true;
    }
    return false;
  };

  const resetLive = () => {
    setLive(null);
    setWorking(null);
    setOverlay(null);
    setReach(null);
    setTransform(null);
  };

  const dropGesture = () => {
    const g = gesture.current;
    if (!g) return;
    try {
      svgRef.current?.releasePointerCapture(g.pointerId);
    } catch {
      /* already released */
    }
    gesture.current = null;
    resetLive();
  };

  dropRef.current = dropGesture;

  const selectedBox = () => {
    const sel = useStore.getState().selection;
    if (!sel || sel.scoreId !== scoreId || sel.page !== page) return null;
    return unionBounds(itemsRef.current.filter((i) => sel.ids.includes(i.id)));
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    setHovering(false);
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    let s = useStore.getState();
    // A stylus on the page starts marking it straight away. Jump links and notes still open with a tap.
    if (e.pointerType === 'pen' && !s.annotating && s.settings.penStarts && !s.locked && !s.pendingLink && !linkAt(toPage(e)) && !noteAt(toPage(e)) && !flagAt(toPage(e))) {
      s.startQuickInk();
      s = useStore.getState();
    }
    if (e.pointerType === 'pen' && s.annotating) {
      // The stylus always wins: drop a stroke a finger had started, and whatever the resting hand was doing.
      dropGesture();
      gestures.penDown();
    }
    if (gesture.current) return;
    closingEditor.current = editor !== null;
    if (e.pointerType === 'touch' && s.annotating && s.settings.stylusOnly) {
      // Stylus-only: a finger or palm never reaches the ink. The viewer still gets the touch for zooming and swiping.
      blockedTouch.current = e.pointerId;
      return;
    }
    press.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now() };
    if (!s.annotating && !s.pendingLink && !s.locked && e.pointerType !== 'pen' && !gestures.isPalm(e.pointerType)) holdToFlag(e);
    if (!s.annotating || s.pendingLink) return;
    if (gestures.pinching) return;
    if (gestures.isPalm(e.pointerType)) {
      press.current = null;
      return;
    }
    const p = toPage(e);
    let started: Gesture | null = null;
    const byButton = penEraserButton(e);
    if (e.pointerType === 'pen') syncPenErasing(byButton);
    const tool = byButton ? 'eraser' : s.tool;

    if (tool === 'pen' || tool === 'highlighter') {
      const draw = startDraw(tool, e);
      started = draw;
      window.clearTimeout(grabTimer.current);
      grabTimer.current = window.setTimeout(() => grab(draw), GRAB_MS);
    } else if (tool === 'eraser') {
      started = startErase(e, byButton);
    } else if (tool === 'shape') {
      started = { kind: 'shape', pointerId: e.pointerId, x0: p.x, y0: p.y, points: [] };
    } else if (tool === 'snip' || tool === 'cut' || tool === 'carry') {
      started = { kind: 'snip', use: tool, pointerId: e.pointerId, x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    } else if (tool === 'select') {
      const box = selectedBox();
      const sel = s.selection!;
      const handle = 14 * p.perPx;
      if (box && Math.hypot(p.x - box.x1, p.y - box.y1) <= handle) {
        started = { kind: 'scale', pointerId: e.pointerId, ids: sel.ids, box, k: 1 };
      } else if (box && p.x >= box.x0 - handle / 2 && p.x <= box.x1 + handle / 2 && p.y >= box.y0 - handle / 2 && p.y <= box.y1 + handle / 2) {
        started = { kind: 'move', pointerId: e.pointerId, ids: sel.ids, x0: p.x, y0: p.y, dx: 0, dy: 0 };
      } else {
        const hit = [...itemsRef.current].reverse().find((item) => hits(item, p.x, p.y, 4 * p.perPx));
        if (hit) {
          // Pressing on a marking and dragging moves it straight away.
          s.setSelection({ scoreId, page, ids: [hit.id] });
          started = { kind: 'move', pointerId: e.pointerId, ids: [hit.id], x0: p.x, y0: p.y, dx: 0, dy: 0 };
        } else started = { kind: 'lasso', pointerId: e.pointerId, points: [p.x, p.y] };
      }
    } else if (tool === 'text' || tool === 'stamp' || tool === 'note') {
      // Text, stamps and notes can be dragged with their own tool.
      const hit = [...itemsRef.current].reverse().find((item) => item.type === tool && hits(item, p.x, p.y, 6 * p.perPx));
      if (hit) started = { kind: 'move', pointerId: e.pointerId, ids: [hit.id], x0: p.x, y0: p.y, dx: 0, dy: 0 };
    }

    if (started) {
      gesture.current = started;
      if (started.kind !== 'move' && started.kind !== 'lasso') press.current = null;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  // What the tool would do, shown under a stylus (or the mouse) that hovers over the page before it touches.
  const [hovering, setHovering] = useState(false);
  const hoverRef = useRef<SVGGElement>(null);
  const hoverAt = useRef('');
  const hover = (e: ReactPointerEvent<SVGSVGElement>) => {
    const s = useStore.getState();
    const ready = !s.pendingLink && !s.locked && !editor && (s.annotating || (e.pointerType === 'pen' && s.settings.penStarts));
    const erasing = penEraserButton(e);
    if (e.pointerType === 'touch' || (e.buttons !== 0 && !erasing) || gesture.current || !ready) return setHovering(false);
    const p = toPage(e);
    // Over a marking that would be moved or opened instead, there is nothing to place.
    const taken = !erasing && ((s.tool === 'stamp' && itemsRef.current.some((i) => i.type === 'stamp' && hits(i, p.x, p.y, 6 * p.perPx))) || (s.tool !== 'eraser' && !!noteAt(p)));
    // Moved directly rather than through React: this runs for every report of the stylus. The eraser's reach is in screen pixels.
    hoverAt.current = `translate(${p.x} ${p.y})${erasing || s.tool === 'eraser' ? ` scale(${p.perPx})` : ''}`;
    hoverRef.current?.setAttribute('transform', hoverAt.current);
    setHovering(!taken);
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    hover(e);
    // Also while the pen hovers, so the toolbar shows the eraser as soon as the button is pressed.
    if (e.pointerType === 'pen' && annotating) syncPenErasing(penEraserButton(e));
    const from = press.current;
    if (from?.pointerId === e.pointerId && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) window.clearTimeout(flagTimer.current);
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    e.stopPropagation();
    if (e.pointerType === 'pen') {
      gestures.lastPenAt = performance.now();
      // Pressing or letting go of the side button mid-stroke switches between drawing and erasing.
      const held = penEraserButton(e);
      if (g.kind === 'draw' && held) {
        finishDraw(g);
        setLive(null);
        gesture.current = startErase(e, true);
        return;
      }
      if (g.kind === 'erase' && g.byButton && !held) {
        const tool = useStore.getState().tool;
        if (g.changed) commit(g.working, g.from);
        setWorking(null);
        setReach(null);
        gesture.current = tool === 'pen' || tool === 'highlighter' ? startDraw(tool, e) : startErase(e, false);
        return;
      }
    }
    if (g.kind === 'draw') {
      const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
      // Measure the page once for all of them.
      const rect = svgRef.current!.getBoundingClientRect();
      const kx = pt.w / rect.width;
      const ky = pt.h / rect.height;
      if (g.snap) {
        g.points = stretchShape(g.snap.shape, g.snap.x, g.snap.y, (e.clientX - rect.left) * kx, (e.clientY - rect.top) * ky);
      } else {
        for (const ev of events.length ? events : [e.nativeEvent]) {
          const x = (ev.clientX - rect.left) * kx;
          const y = (ev.clientY - rect.top) * ky;
          const n = g.points.length;
          if (Math.hypot(x - g.points[n - 2], y - g.points[n - 1]) > 0.35) {
            g.points.push(x, y);
            g.pressure?.push(Math.max(0.05, ev.pressure || 0.5));
          }
        }
        // Resting is staying within a few pixels: a held stylus never keeps perfectly still.
        if (Math.hypot(e.clientX - g.still.x, e.clientY - g.still.y) > 3) {
          g.still = { x: e.clientX, y: e.clientY };
          window.clearTimeout(holdTimer.current);
          holdTimer.current = window.setTimeout(() => tidy(g), HOLD_MS);
        }
      }
      liveFrame.current ||= requestAnimationFrame(paintLive);
      return;
    }
    if (g.kind === 'erase') return eraseAt(g, e);
    const p = toPage(e);
    const s = useStore.getState();
    if (g.kind === 'shape') {
      g.points = shapePoints(s.shapeKind, g.x0, g.y0, p.x, p.y);
      setOverlay({ kind: 'shape', d: polylineD(g.points), color: s.inkColor, width: PEN_WIDTHS[s.sizes.shape], opacity: s.opacities.shape });
    } else if (g.kind === 'lasso') {
      const n = g.points.length;
      if (Math.hypot(p.x - g.points[n - 2], p.y - g.points[n - 1]) > 1.5 * p.perPx) g.points.push(p.x, p.y);
      if (g.points.length > 4) press.current = null;
      setOverlay({ kind: 'lasso', d: polylineD(g.points) + 'Z' });
    } else if (g.kind === 'snip') {
      g.x1 = p.x;
      g.y1 = p.y;
      const x = Math.min(g.x0, g.x1);
      const y = Math.min(g.y0, g.y1);
      setOverlay({ kind: 'snip', d: `M${x} ${y}h${Math.abs(g.x1 - g.x0)}v${Math.abs(g.y1 - g.y0)}h${-Math.abs(g.x1 - g.x0)}Z` });
    } else if (g.kind === 'move') {
      g.dx = p.x - g.x0;
      g.dy = p.y - g.y0;
      if (Math.hypot(g.dx, g.dy) > 3 * p.perPx) press.current = null;
      setTransform({ ids: g.ids, dx: g.dx, dy: g.dy, k: 1 });
    } else if (g.kind === 'scale') {
      const { box } = g;
      const diag = Math.hypot(box.x1 - box.x0, box.y1 - box.y0) || 1;
      g.k = Math.max(0.2, Math.min(6, Math.hypot(p.x - box.x0, p.y - box.y0) / diag));
      setTransform({ ids: g.ids, dx: 0, dy: 0, k: g.k, box });
    }
  };

  const finishSnip = async (box: Box) => {
    const s = useStore.getState();
    try {
      const src = await snipPage(scoreId, page, box);
      const image: ImageItem = { id: uid(), type: 'image', x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0, src };
      // Markings that sit inside the snipped area come along with it.
      const inside = itemsRef.current.filter((item) => {
        const b = bounds(item);
        return b.x0 >= box.x0 && b.x1 <= box.x1 && b.y0 >= box.y0 && b.y1 <= box.y1;
      });
      s.setClipboard([image, ...inside], key);
      s.showToast('Copied. Go to the page where you want it and tap Paste.');
    } catch {
      s.showToast('That part of the page could not be copied.');
    }
  };

  /** Grey out a passage. A box over nearly the whole page cuts the page, so turning skips it. */
  const finishCut = (drawn: Box) => {
    const x0 = Math.max(0, drawn.x0);
    const y0 = Math.max(0, drawn.y0);
    const w = Math.min(pt.w, drawn.x1) - x0;
    const h = Math.min(pt.h, drawn.y1) - y0;
    if (w <= 0 || h <= 0) return;
    if (w > pt.w * WHOLE.w && h > pt.h * WHOLE.h) return useStore.getState().setPageCut(scoreId, page, true);
    commit([...itemsRef.current, tag({ id: uid(), type: 'cut' as const, x: x0, y: y0, w, h })]);
  };

  /** Bring the boxed bars forward: they also show at the top of the next page, so the page can be turned before them. */
  const finishCarry = (drawn: Box) => {
    const s = useStore.getState();
    const score = s.scores[scoreId];
    const x = Math.max(0, drawn.x0);
    const y = Math.max(0, drawn.y0);
    const w = Math.min(pt.w, drawn.x1) - x;
    const h = Math.min(pt.h, drawn.y1) - y;
    if (!score || w <= 0 || h <= 0) return;
    const next = pageBeside(page, 1, score.pageCount, score.cutPages);
    if (next === null) return s.showToast('There is no page after this one to bring these bars to.');
    commit([...itemsRef.current, tag({ id: uid(), type: 'carry' as const, x, y, w, h })]);
    if (s.settings.layout === 'scroll') s.showToast('Saved. Bars brought forward show in the Turn pages layout, where there are pages to turn.');
    else if (s.spread && next === page + 1 && page % 2 === 1) s.showToast(`Saved. Page ${next} is beside this one now. With one page on screen, these bars show at the top of it.`);
    else s.showToast(`These bars now also show at the top of page ${next}. Turn before you reach them.`);
  };

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    window.clearTimeout(flagTimer.current);
    if (flagged.current === e.pointerId) {
      // This press dropped a flag: it is not a tap or a swipe as well.
      flagged.current = null;
      gestures.consumed.add(e.nativeEvent);
      return;
    }
    const g = gesture.current;
    if (blockedTouch.current === e.pointerId) {
      blockedTouch.current = null;
      // A finger-only user would otherwise wonder why nothing happens. Never shown once a stylus has been used.
      const pinched = gestures.pinching || performance.now() - gestures.lastPinchAt < 400;
      if (gestures.lastPenAt === -Infinity && !pinched) useStore.getState().hintStylusOnly();
      return;
    }
    const pressed = press.current;
    press.current = null;
    const isTap =
      !!pressed && pressed.pointerId === e.pointerId && !gestures.pinching && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) <= 10 && performance.now() - pressed.at < 700;
    if (!g) {
      if (isTap && handleTap(toPage(e))) gestures.consumed.add(e.nativeEvent);
      return;
    }
    if (g.pointerId !== e.pointerId) return;
    e.stopPropagation();
    gesture.current = null;
    if (e.pointerType === 'pen') gestures.lastPenAt = performance.now();
    const s = useStore.getState();
    const current = itemsRef.current;
    const round = (n: number) => Math.round(n * 100) / 100;

    if (isTap && (g.kind === 'move' || g.kind === 'lasso')) {
      // A tap with the select, text, stamp or note tool, not a drag.
      resetLive();
      handleTap(toPage(e));
      return;
    }

    if (g.kind === 'draw') {
      // A tap on a note reads it, also with the pen in hand: nobody means to leave a dot on it.
      const p = toPage(e);
      const still = g.points.every((n, i) => Math.abs(n - g.points[i % 2]) < 4 * p.perPx);
      const note = still ? noteAt(p) : undefined;
      if (note) openNote(p, note.id);
      else finishDraw(g);
    } else if (g.kind === 'erase') {
      if (g.changed) commit(g.working, g.from);
    } else if (g.kind === 'shape') {
      if (g.points.length >= 4 && Math.hypot(g.points[2] - g.points[0], g.points[3] - g.points[1]) + Math.abs(g.points[g.points.length - 1] - g.points[1]) > 2) {
        const stroke: StrokeItem = tag({ id: uid(), type: 'stroke', tool: 'pen', color: s.inkColor, width: PEN_WIDTHS[s.sizes.shape], points: g.points.map(round), straight: true, ...(s.opacities.shape < 1 ? { opacity: s.opacities.shape } : {}) });
        commit([...current, stroke]);
      }
    } else if (g.kind === 'lasso') {
      const caught = itemsInLasso(current, g.points);
      s.setSelection(caught.length ? { scoreId, page, ids: caught.map((i) => i.id) } : null);
    } else if (g.kind === 'snip') {
      const box = { x0: Math.min(g.x0, g.x1), y0: Math.min(g.y0, g.y1), x1: Math.max(g.x0, g.x1), y1: Math.max(g.y0, g.y1) };
      if (box.x1 - box.x0 > 8 && box.y1 - box.y0 > 8) void (g.use === 'cut' ? finishCut(box) : g.use === 'carry' ? finishCarry(box) : finishSnip(box));
    } else if (g.kind === 'move') {
      if (g.dx || g.dy) commit(current.map((item) => (g.ids.includes(item.id) ? moveItem(item, g.dx, g.dy) : item)));
      // Picked up with the pen: put down and let go, ready to draw again.
      if (g.grabbed) s.setSelection(null);
    } else if (g.kind === 'scale') {
      if (g.k !== 1) commit(current.map((item) => (g.ids.includes(item.id) ? scaleItem(item, g.k, g.box.x0, g.box.y0) : item)));
    }
    resetLive();
  };

  const onPointerCancel = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'pen') syncPenErasing(false);
    window.clearTimeout(flagTimer.current);
    if (flagged.current === e.pointerId) flagged.current = null;
    press.current = null;
    if (blockedTouch.current === e.pointerId) blockedTouch.current = null;
    if (gesture.current?.pointerId !== e.pointerId) return;
    gesture.current = null;
    resetLive();
  };

  /** The box grows with what is typed: as many rows as lines, as wide as the longest. */
  const fitEditor = (el: HTMLTextAreaElement) => {
    const lines = el.value.split('\n');
    el.rows = lines.length;
    const size = parseFloat(el.style.fontSize) || 16;
    el.style.width = `${Math.ceil(Math.max(...lines.map((line) => textWidth(line, size)))) + 16}px`;
  };

  const commitEditor = (value: string) => {
    if (!editor) return;
    // Spaces at line ends and empty lines at either end are dropped; empty lines between are kept.
    const lines = value.split('\n').map((line) => line.trimEnd());
    while (lines.length && !lines[0]) lines.shift();
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    const text = lines.join('\n').trimStart();
    const current = itemsRef.current;
    if (editor.id) {
      const existing = current.find((item) => item.id === editor.id);
      if (existing && existing.type === 'text' && existing.text !== text) {
        commit(text ? current.map((item) => (item.id === editor.id ? { ...existing, text } : item)) : current.filter((item) => item.id !== editor.id));
      }
    } else if (text) {
      commit([...current, tag({ id: uid(), type: 'text' as const, x: editor.x, y: editor.y, text, size: editor.size, color: editor.color })]);
    }
    setEditor(null);
  };

  // What to draw: the erased working copy while erasing, with any selection being moved or resized.
  let shown = (working ?? items).filter((item) => item.id !== editor?.id);
  if (transform) {
    shown = shown.map((item) =>
      transform.ids.includes(item.id) ? (transform.box ? scaleItem(item, transform.k, transform.box.x0, transform.box.y0) : moveItem(item, transform.dx, transform.dy)) : item,
    );
  }
  const selBox = selection ? unionBounds(shown.filter((i) => selection.ids.includes(i.id))) : null;
  const whole = useMemo(() => wholeCut(pt.w, pt.h), [pt.w, pt.h]);
  // Where to turn: at the first of the bars that are brought forward. Only where the next page is not on screen anyway.
  const turnsHere = useStore((s) => s.settings.layout === 'pages' && !(s.spread && page % 2 === 1));
  const [turnAt] = carriesOn(shown, NO_HIDDEN);
  const viewBox = `0 0 ${pt.w} ${pt.h}`;
  const pageLinks = links.filter((link) => link.from.page === page);
  const flashing = flash && flash.scoreId === scoreId && flash.page === page ? flash : null;
  const pendingHere = pendingLink && pendingLink.scoreId === scoreId && pendingLink.page === page ? pendingLink : null;
  const pad = 3;
  const stopPress = (e: React.PointerEvent) => e.stopPropagation();

  return (
    <>
      {/* Highlighter strokes sit in their own layer so they multiply with the page instead of covering the notes. */}
      <svg className="ink ink-highlight" viewBox={viewBox} aria-hidden="true">
        {shown.map((item) => (isHighlight(item) ? <ItemView key={item.id} item={item} /> : null))}
        {live?.tool === 'highlighter' && <path ref={liveRef} d={live.d} fill="none" stroke={live.color} strokeWidth={live.width} opacity={live.opacity} strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      <svg
        ref={svgRef}
        className={`ink ink-main${annotating ? ` ink-on tool-${tool}` : ''}${pendingLink ? ' ink-target' : ''}${turnsHere ? '' : ' no-carry'}`}
        viewBox={viewBox}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={(e) => {
          setHovering(false);
          if (e.pointerType === 'pen' && !gesture.current) syncPenErasing(false);
        }}
        onContextMenu={(e) => e.preventDefault()}
        // After a tap with a finger or stylus the browser sends mouse events for it, which would take the keyboard from a box the tap has just opened.
        onMouseDown={(e) => {
          if (placeInput.current) e.preventDefault();
        }}
      >
        {shown.map((item) => (isHighlight(item) ? null : <ItemView key={item.id} item={item} />))}
        {live?.tool === 'pen' &&
          (live.filled ? (
            <path ref={liveRef} d={live.d} fill={live.color} opacity={live.opacity} />
          ) : (
            <path ref={liveRef} d={live.d} fill="none" stroke={live.color} strokeWidth={live.width} opacity={live.opacity} strokeLinecap="round" strokeLinejoin="round" />
          ))}
        {overlay?.kind === 'shape' && <path d={overlay.d} fill="none" stroke={overlay.color} strokeWidth={overlay.width} opacity={overlay.opacity} strokeLinecap="round" strokeLinejoin="round" />}
        {overlay && overlay.kind !== 'shape' && <path d={overlay.d} className={`marquee marquee-${overlay.kind}`} />}
        {hovering && (
          <g ref={hoverRef} transform={hoverAt.current} className="hover-mark">
            <HoverMark markScale={markScale} />
          </g>
        )}
        {reach && <circle className="eraser-reach" cx={reach.x} cy={reach.y} r={reach.r} />}
        {selBox && (
          <g className="sel">
            <rect x={selBox.x0 - pad} y={selBox.y0 - pad} width={selBox.x1 - selBox.x0 + pad * 2} height={selBox.y1 - selBox.y0 + pad * 2} className="sel-box" />
            <circle cx={selBox.x1} cy={selBox.y1} r={5} className="sel-handle" />
          </g>
        )}
        {pageCut && <ItemView item={whole} />}
        {turnAt && turnsHere && (
          <g className="carry-turn" transform={`translate(${turnAt.x} ${turnAt.y < 15 ? turnAt.y + 14 : turnAt.y - 1})`} aria-label="Turn the page here">
            <rect y={-12} width={38} height={12} rx={3} />
            <text x={4} y={-3}>
              Turn
            </text>
            <path d="M27 -6h7M31.5 -8.5l2.5 2.5-2.5 2.5" />
          </g>
        )}
        {annotating &&
          tool === 'place' &&
          places.map((p) =>
            p.page === page && p.id !== placing?.id ? (
              <g key={p.id} className="place" transform={`translate(${p.x} ${p.y})`} role="button" aria-label={`Rename or remove ${placeName(p.label)}`}>
                <rect x={-7 - p.label.length * 3} y={-9} width={14 + p.label.length * 6} height={18} rx={5} />
                <text y={4} textAnchor="middle">
                  {p.label}
                </text>
              </g>
            ) : null,
          )}
        {!locked &&
          flags.map((f) =>
            f.page === page && !f.done ? (
              <g key={f.id} className="flag" transform={`translate(${f.x} ${f.y})`} role="button" aria-label={`Flag${f.text ? `: ${f.text}` : ''}`}>
                <path d="M0 0V-18" className="flag-pole" />
                <path d="M0 -18L12 -13.5L0 -9z" className="flag-cloth" />
              </g>
            ) : null,
          )}
        {pageLinks.map((link) => (
          <g key={link.id} className="jump" transform={`translate(${link.from.x} ${link.from.y})`} role="button" aria-label={`Jump to page ${link.to.page}${link.label ? `: ${link.label}` : ''}`}>
            <circle r={16} className="jump-reach" />
            <circle r={9} className="jump-dot" />
            <path d="M-4 2.5a4.5 4.5 0 0 1 4.5-4.5h3.5M1.5-4.5L4.5-2 1.5 0.5" className="jump-arrow" />
            <text x={13} y={3.6} className="jump-label">
              {link.label || `p. ${link.to.page}`}
            </text>
          </g>
        ))}
        {pendingHere && <circle cx={pendingHere.x} cy={pendingHere.y} r={9} className="jump-pending" />}
        {flashing?.box && <rect key={flashing.at} x={flashing.x - 2} y={flashing.y - 2} width={flashing.box.w + 4} height={flashing.box.h + 4} rx={3} className="found" />}
        {flashing && !flashing.box && <circle key={flashing.at} cx={flashing.x} cy={flashing.y} r={14} className="jump-flash" />}
      </svg>
      {selBox && !transform && annotating && (
        <div
          className={`sel-actions${selBox.y0 < 60 ? ' sel-actions-below' : ''}`}
          style={{
            left: `${(Math.min(Math.max((selBox.x0 + selBox.x1) / 2, 90), pt.w - 90) / pt.w) * 100}%`,
            top: `${((selBox.y0 < 60 ? selBox.y1 + pad : selBox.y0 - pad) / pt.h) * 100}%`,
          }}
          onPointerDown={stopPress}
          onPointerUp={stopPress}
        >
          <button onClick={() => useStore.getState().copySelection()}>
            <Icon name="copy" size={18} />
            Copy
          </button>
          <button onClick={() => useStore.getState().duplicateSelection()}>
            <Icon name="duplicate" size={18} />
            Duplicate
          </button>
          <button onClick={() => setNaming(true)}>
            <Icon name="stamp" size={18} />
            Save as stamp
          </button>
          <button onClick={() => useStore.getState().deleteSelection()}>
            <Icon name="trash" size={18} />
            Delete
          </button>
        </div>
      )}
      {naming && selBox && (
        <form
          className="stamp-namer"
          style={{ left: `${(Math.min(Math.max((selBox.x0 + selBox.x1) / 2, 120), pt.w - 120) / pt.w) * 100}%`, top: `${((selBox.y1 + pad) / pt.h) * 100}%` }}
          onPointerDown={stopPress}
          onPointerUp={stopPress}
          onSubmit={(e) => {
            e.preventDefault();
            const name = typed(e.currentTarget, 'name');
            const chosen = items.filter((i) => selection?.ids.includes(i.id));
            const b = unionBounds(chosen)!;
            const cx = (b.x0 + b.x1) / 2;
            const cy = (b.y0 + b.y1) / 2;
            // Store the drawing centred on (0, 0) at the medium stamp size, without its layer.
            useStore.getState().saveCustomStamp(
              name,
              chosen.map((i) => {
                const moved = moveItem(i, -cx, -cy);
                delete moved.layer;
                return { ...moved, id: uid() };
              }),
            );
            setNaming(false);
          }}
        >
          <input name="name" autoFocus placeholder="Stamp name, for example Breath" aria-label="Stamp name" onKeyDown={(e) => e.stopPropagation()} />
          <button className="btn btn-primary" type="submit">
            Save
          </button>
          <button className="btn" type="button" onClick={() => setNaming(false)}>
            Cancel
          </button>
        </form>
      )}
      {placing && (
        <form
          key={placing.id}
          className="stamp-namer place-namer"
          style={{ left: `${(Math.min(Math.max(placing.x, 90), pt.w - 90) / pt.w) * 100}%`, top: `${(placing.y / pt.h) * 100}%` }}
          onPointerDown={stopPress}
          onPointerUp={stopPress}
          onSubmit={(e) => {
            e.preventDefault();
            savePlace();
          }}
        >
          <input
            ref={placeInput}
            autoFocus
            defaultValue={placing.label}
            placeholder="C or 112"
            aria-label="Bar number or rehearsal letter"
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={24}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') setPlacing(null);
            }}
          />
          <button className="btn btn-primary" type="submit">
            Save
          </button>
          {places.some((p) => p.id === placing.id) && (
            <button
              className="icon-btn"
              type="button"
              aria-label="Remove this mark"
              onClick={() => {
                useStore.getState().putPlace(scoreId, { ...placing, label: '' });
                setPlacing(null);
              }}
            >
              <Icon name="trash" size={18} />
            </button>
          )}
        </form>
      )}
      {editor && (
        <textarea
          className="text-editor"
          autoFocus
          defaultValue={editor.text}
          aria-label="Text annotation"
          placeholder="Type. Return starts a new line"
          rows={editor.text.split('\n').length}
          ref={(el) => {
            if (el) fitEditor(el);
          }}
          onInput={(e) => fitEditor(e.currentTarget)}
          style={{
            left: `${(editor.x / pt.w) * 100}%`,
            top: `${(editor.y / pt.h) * 100}%`,
            fontSize: editor.size * cssScale,
            color: editor.color,
          }}
          onPointerDown={stopPress}
          onPointerUp={stopPress}
          onClick={(e) => e.stopPropagation()}
          onBlur={(e) => commitEditor(e.currentTarget.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            // Return is a new line; with Ctrl or Cmd it finishes, as does tapping anywhere else.
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.blur();
            if (e.key === 'Escape') setEditor(null);
          }}
        />
      )}
    </>
  );
});
