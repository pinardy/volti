import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { cleanUpOf } from '../cleanUp';
import { usePaper } from '../paper';
import { pageSize, renderPageToCanvas } from '../pdf';
import { pageKey, useStore } from '../store';
import { layerOf, layersOf, scaleMarks, wholeCut } from '../types';
import { Icon } from './Icon';
import { StaticInk } from './Ink';

/** Width of the glass, and how much it magnifies. */
const GLASS = 240;
const RIM = 3;
const ZOOM = 2.4;
/** The largest picture drawn for it. Older tablets run out of canvas memory beyond this. */
const MAX_PIXELS = 9_000_000;

/** The page under the middle of the glass, and where it is on the screen. */
interface Under {
  page: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A magnifying glass to drag over a cramped passage, without zooming the page itself. */
export function Loupe() {
  const on = useStore((s) => s.loupe && !!s.activeId);
  const scoreId = useStore((s) => s.activeId);
  return on && scoreId ? <Glass scoreId={scoreId} /> : null;
}

function Glass({ scoreId }: { scoreId: string }) {
  const paper = usePaper();
  const [at, setAt] = useState(() => ({ x: window.innerWidth / 2, y: window.innerHeight * 0.4 }));
  const atRef = useRef(at);
  atRef.current = at;
  const [under, setUnder] = useState<Under | null>(null);
  const holder = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);

  // Look again after every move, and now and then for a page that was turned or zoomed beneath it.
  const look = () => {
    const { x, y } = atRef.current;
    const sheet = document
      .elementsFromPoint(x, y)
      .map((el) => el.closest<HTMLElement>('.stage > .viewer .sheet'))
      .find(Boolean);
    const rect = sheet?.getBoundingClientRect();
    const next = sheet && rect ? { page: Number(sheet.dataset.page), left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null;
    setUnder((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
  };
  useEffect(look, [at, scoreId]);
  useEffect(() => {
    const timer = window.setInterval(look, 200);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || useStore.getState().panel) return;
      e.stopImmediatePropagation();
      useStore.getState().setLoupe(false);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  // The page drawn at the glass's own size, so the notes in it are sharp.
  const page = under?.page;
  const pixels = under ? Math.round(Math.min(under.width * ZOOM * (window.devicePixelRatio || 1), Math.sqrt((MAX_PIXELS * under.width) / under.height))) : 0;
  // A faint copy is as clean in the glass as on the page under it. Pasted copies of bars follow through `--clean-up`.
  const cleanUp = useStore((s) => !!s.scores[scoreId]?.cleanUp);
  const [filter, setFilter] = useState('');
  useEffect(() => {
    if (!page || !pixels) return;
    let wanted = true;
    // Once a pinch has come to rest, not at every step of it.
    const timer = window.setTimeout(() => {
      renderPageToCanvas(scoreId, page, pixels).then(
        (canvas) => {
          if (!wanted) return;
          canvas.style.filter = cleanUpOf(scoreId, page, canvas);
          setFilter(canvas.style.filter);
          holder.current?.replaceChildren(canvas);
        },
        () => {},
      );
    }, 120);
    return () => {
      wanted = false;
      window.clearTimeout(timer);
    };
  }, [scoreId, page, pixels]);
  // Switched on or off while the glass is out.
  useEffect(() => {
    const canvas = holder.current?.querySelector('canvas');
    if (!canvas || !page) return;
    canvas.style.filter = cleanUpOf(scoreId, page, canvas);
    setFilter(canvas.style.filter);
  }, [cleanUp, scoreId, page]);
  // Another page's music must not stay in the glass while this one is drawn.
  useEffect(() => () => holder.current?.replaceChildren(), [scoreId, page]);

  const score = useStore((s) => s.scores[scoreId]);
  const items = useStore((s) => (page ? s.items[pageKey(scoreId, page)] : undefined));
  const shown = useMemo(() => {
    const hidden = new Set(layersOf(score ?? {}).filter((l) => !l.visible).map((l) => l.id));
    return scaleMarks((items ?? []).filter((i) => !hidden.has(layerOf(i))), score?.markScale ?? 1);
  }, [items, score]);
  const [pt, setPt] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    let wanted = true;
    if (page) void pageSize(scoreId, page).then((size) => wanted && setPt(size), () => {});
    return () => void (wanted = false);
  }, [scoreId, page]);

  const down = (e: ReactPointerEvent<HTMLElement>) => {
    if (drag.current || (e.target as Element).closest('button')) return;
    drag.current = { id: e.pointerId, dx: at.x - e.clientX, dy: at.y - e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (d?.id !== e.pointerId) return;
    setAt({ x: Math.max(0, Math.min(window.innerWidth, e.clientX + d.dx)), y: Math.max(0, Math.min(window.innerHeight, e.clientY + d.dy)) });
  };
  const up = (e: ReactPointerEvent<HTMLElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  return (
    <div className={`loupe paper-${paper}`} role="group" aria-label="Magnifying glass" style={{ left: at.x - GLASS / 2, top: at.y - GLASS / 2, width: GLASS }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="loupe-glass" style={{ height: GLASS, borderWidth: RIM }}>
        {under && (
          <div className="crop-frame" style={{ width: under.width * ZOOM, height: under.height * ZOOM, left: GLASS / 2 - RIM - (at.x - under.left) * ZOOM, top: GLASS / 2 - RIM - (at.y - under.top) * ZOOM, '--clean-up': filter || undefined } as CSSProperties}>
            <div className="sheet-canvas" ref={holder} />
            {pt && <StaticInk items={page && score?.cutPages?.includes(page) ? [...shown, wholeCut(pt.w, pt.h)] : shown} w={pt.w} h={pt.h} />}
          </div>
        )}
      </div>
      {/* A grip below the glass, so the hand need not cover what is being read. */}
      <div className="loupe-grip">
        <Icon name="grip" size={20} />
        <button className="icon-btn" aria-label="Close the magnifying glass" onClick={() => useStore.getState().setLoupe(false)}>
          <Icon name="close" size={18} />
        </button>
      </div>
    </div>
  );
}
