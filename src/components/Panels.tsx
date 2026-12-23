import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { cleanCanvas, isCleanedUp } from '../cleanUp';
import { detectCrop } from '../crop';
import { pageSize, renderPageToCanvas } from '../pdf';
import { usePresence } from '../presence';
import { usePaper } from '../paper';
import { pageKey, useStore } from '../store';
import { applyPageEdits, isUnchanged, planOf, type PlanPage } from '../pageEdit';
import { ORDER_LOST } from '../playOrder';
import { guardScroll, startReorder } from '../reorder';
import { readOutline, type OutlineEntry } from '../pdf';
import { layerOf, layersOf, scaleMarks, uid, type Crop, type Item, type Score } from '../types';
import { Icon } from './Icon';
import { Slider } from './Slider';
import { StaticInk } from './Ink';

const thumbs = new Map<string, string>();
/** A score shown cleaned up has its small pictures cleaned too, and kept apart from the ones made before. */
const thumbKey = (scoreId: string, page: number, rev: number, clean = isCleanedUp(scoreId)) => `${scoreId}:${rev}:${page}${clean ? ':clean' : ''}`;

export const cachedThumbnail = (scoreId: string, page: number, rev = 0) => thumbs.get(thumbKey(scoreId, page, rev));

/** Thumbnails being drawn, so a page asked for twice is drawn once. */
const drawing = new Map<string, Promise<string>>();
// Two at a time: the overview asks for a screenful at once, and a scanned page takes tens of megabytes to decode.
let busy = 0;
const waiting: (() => void)[] = [];

export function thumbnail(scoreId: string, page: number, rev = 0): Promise<string> {
  const clean = isCleanedUp(scoreId);
  const key = thumbKey(scoreId, page, rev, clean);
  const cached = thumbs.get(key);
  if (cached) return Promise.resolve(cached);
  let job = drawing.get(key);
  if (!job) {
    job = (async () => {
      if (busy >= 2) await new Promise<void>((go) => waiting.push(go));
      else busy++;
      try {
        const canvas = await renderPageToCanvas(scoreId, page, 260);
        if (clean) cleanCanvas(canvas);
        const url = canvas.toDataURL('image/jpeg', 0.82);
        canvas.width = canvas.height = 0;
        thumbs.set(key, url);
        return url;
      } finally {
        drawing.delete(key);
        // Hand this place straight to the next in line, if there is one.
        const next = waiting.shift();
        if (next) next();
        else busy--;
      }
    })();
    drawing.set(key, job);
  }
  return job;
}

const NO_ITEMS: Item[] = [];

interface ThumbProps {
  scoreId: string;
  page: number;
  current: boolean;
  title?: string;
  /** A note under the page, without the bookmark ribbon. */
  note?: string;
  label?: string;
  rotate?: number;
  dim?: boolean;
  /** For what only one panel shows about a page. */
  className?: string;
  onPick(): void;
  /** Lets the page be dragged to a new place. */
  onDragStart?(e: ReactPointerEvent<HTMLButtonElement>): void;
}

export function Thumb({ scoreId, page, current, title, note, label, rotate = 0, dim, className, onPick, onDragStart }: ThumbProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const rev = useStore((s) => s.scores[scoreId]?.rev ?? 0);
  const cleanUp = useStore((s) => !!s.scores[scoreId]?.cleanUp);
  const [src, setSrc] = useState(() => cachedThumbnail(scoreId, page, rev) ?? '');
  const [pt, setPt] = useState<{ w: number; h: number } | null>(null);
  const all = useStore((s) => s.items[pageKey(scoreId, page)]) ?? NO_ITEMS;
  const loaded = useStore((s) => pageKey(scoreId, page) in s.items);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen && !loaded) void useStore.getState().loadItems(scoreId, page);
  }, [seen, loaded, scoreId, page]);
  const layers = useStore((s) => s.scores[scoreId]?.layers);
  const hidden = new Set(layersOf({ layers }).filter((l) => !l.visible).map((l) => l.id));
  const markScale = useStore((s) => s.scores[scoreId]?.markScale ?? 1);
  const items = scaleMarks(hidden.size ? all.filter((i) => !hidden.has(layerOf(i))) : all, markScale);

  useEffect(() => {
    const el = ref.current!;
    let done = false;
    // Draw a thumbnail only once it scrolls into view.
    const observer = new IntersectionObserver(
      (entries) => {
        if (done || !entries.some((e) => e.isIntersecting)) return;
        done = true;
        setSeen(true);
        observer.disconnect();
        void useStore.getState().loadItems(scoreId, page);
        void pageSize(scoreId, page).then(setPt);
        void thumbnail(scoreId, page, rev).then(setSrc).catch(() => {});
      },
      { rootMargin: '300px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [scoreId, page, rev, cleanUp]);

  // A page turned on its side is drawn turned, shrunk to fit the same slot.
  const sideways = rotate % 180 !== 0 && pt;
  const turn = rotate ? { transform: `rotate(${rotate}deg)${sideways ? ` scale(${Math.min(pt.w / pt.h, pt.h / pt.w)})` : ''}` } : {};

  return (
    <button ref={ref} className={`thumb${current ? ' is-current' : ''}${dim ? ' is-dim' : ''}${className ? ` ${className}` : ''}`} onClick={onPick} onPointerDown={onDragStart} aria-pressed={label !== undefined ? current : undefined} aria-label={label ?? `Page ${page}${title ? `, ${title}` : ''}`}>
      <span className="thumb-page" style={{ ...(pt ? { aspectRatio: `${pt.w} / ${pt.h}` } : {}), ...turn }}>
        {src && <img src={src} alt="" draggable={false} />}
        {pt && items.length > 0 && <StaticInk items={items} w={pt.w} h={pt.h} />}
        {title && <span className="ribbon" />}
      </span>
      <span className="thumb-label">
        {page}
        {(title ?? note) && <em>{title ?? note}</em>}
      </span>
    </button>
  );
}

function BlankThumb({ current, label, onPick, onDragStart }: { current: boolean; label: string; onPick(): void; onDragStart?(e: ReactPointerEvent<HTMLButtonElement>): void }) {
  return (
    <button className={`thumb${current ? ' is-current' : ''}`} onClick={onPick} onPointerDown={onDragStart} aria-pressed={current} aria-label={label}>
      <span className="thumb-page thumb-blank" />
      <span className="thumb-label">Blank</span>
    </button>
  );
}

function PageEditor({ score, onDone }: { score: Score; onDone(): void }) {
  const scores = useStore((s) => s.scores);
  const { pagesEdited, showToast, setPosition } = useStore.getState();
  const [plan, setPlan] = useState<PlanPage[]>(() => planOf(score));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState(`${score.name} (part)`);
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => guardScroll(gridRef.current!), []);
  const others = Object.values(scores).filter((s) => s.id !== score.id).sort((a, b) => a.name.localeCompare(b.name));
  const sel = plan.filter((p) => picked.has(p.key));
  const anyOut = plan.some((p) => p.out);

  const toggle = (key: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const move = (dir: -1 | 1) =>
    setPlan((current) => {
      const next = [...current];
      const order = dir === -1 ? next.map((_, i) => i) : next.map((_, i) => next.length - 1 - i);
      for (const i of order) {
        const j = i + dir;
        if (picked.has(next[i].key) && j >= 0 && j < next.length && !picked.has(next[j].key)) [next[i], next[j]] = [next[j], next[i]];
      }
      return next;
    });

  // Drag a page to a new place: straight away with a mouse, after a press and hold with a finger, so a swipe still scrolls.
  const drag = (e: ReactPointerEvent<HTMLButtonElement>) =>
    startReorder(e, {
      item: e.currentTarget,
      container: e.currentTarget.parentElement!,
      selector: ':scope > .thumb',
      axis: 'grid',
      holdForTouch: true,
      onDrop: (from, to) =>
        setPlan((current) => {
          const next = [...current];
          next.splice(to, 0, ...next.splice(from, 1));
          // Dragging one of several selected pages brings the others along, in their order, to where it lands.
          if (!picked.has(current[from].key) || picked.size < 2) return next;
          const before = next.slice(0, to).filter((p) => !picked.has(p.key)).length;
          const rest = next.filter((p) => !picked.has(p.key));
          return [...rest.slice(0, before), ...current.filter((p) => picked.has(p.key)), ...rest.slice(before)];
        }),
    });

  const afterSelection = (make: (p: PlanPage) => PlanPage[]) =>
    setPlan((current) => current.flatMap((p) => (picked.has(p.key) ? [p, ...make(p)] : [p])));

  const save = async () => {
    setBusy(true);
    try {
      const r = await applyPageEdits(score, plan, scores, newName);
      await pagesEdited(score.id);
      setPosition(score.id, { page: Math.min(useStore.getState().positions[score.id]?.page ?? 1, r.pageCount), half: false });
      const saved = r.newScore ? `Saved. ${r.newScore.pageCount} ${r.newScore.pageCount === 1 ? 'page' : 'pages'} moved to “${r.newScore.name}”, in your library.` : 'Pages saved.';
      showToast(r.orderLost ? `${saved} ${ORDER_LOST}` : saved);
      onDone();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'The pages could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const n = sel.length;
  return (
    <>
      <div className="page-tools" role="toolbar" aria-label="Edit pages">
        <span className="page-tools-count">{n > 1 ? `${n} selected. Drag one to move them all` : n ? '1 selected' : 'Tap pages to select them, drag to move one'}</span>
        <button className="btn" disabled={!n} onClick={() => move(-1)}>
          <Icon name="left" size={18} />
          Earlier
        </button>
        <button className="btn" disabled={!n} onClick={() => move(1)}>
          Later
          <Icon name="right" size={18} />
        </button>
        <button className="btn" disabled={!n || sel.some((p) => !p.src)} onClick={() => setPlan((c) => c.map((p) => (picked.has(p.key) ? { ...p, rotate: (p.rotate + 90) % 360 } : p)))}>
          <Icon name="rotate" size={18} />
          Rotate
        </button>
        <button className="btn" disabled={!n} onClick={() => afterSelection((p) => [{ ...p, key: uid() }])}>
          <Icon name="duplicate" size={18} />
          Duplicate
        </button>
        <button className="btn" disabled={!n} onClick={() => afterSelection(() => [{ key: uid(), src: null, page: 0, rotate: 0, out: false }])}>
          <Icon name="plus" size={18} />
          Blank page after
        </button>
        <button className="btn" disabled={!n} onClick={() => setPlan((c) => c.map((p) => (picked.has(p.key) ? { ...p, out: !sel.every((x) => x.out) } : p)))}>
          <Icon name="split" size={18} />
          {n && sel.every((x) => x.out) ? 'Keep in this score' : 'Move to new score'}
        </button>
        <button
          className="btn"
          disabled={!n}
          onClick={() => {
            setPlan((c) => c.filter((p) => !picked.has(p.key)));
            setPicked(new Set());
          }}
        >
          <Icon name="trash" size={18} />
          Delete
        </button>
        <select
          aria-label="Add pages from another score"
          value=""
          disabled={!others.length}
          onChange={(e) => {
            const other = scores[e.currentTarget.value];
            if (other) setPlan((c) => [...c, ...planOf(other)]);
          }}
        >
          <option value="">{others.length ? 'Add pages from…' : 'No other scores'}</option>
          {others.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </div>
      <div className="overview-grid" ref={gridRef}>
        {plan.map((p, i) =>
          p.src ? (
            <Thumb
              key={p.key}
              scoreId={p.src}
              page={p.page}
              current={picked.has(p.key)}
              rotate={p.rotate}
              dim={p.out}
              note={p.out ? 'New score' : p.src !== score.id ? scores[p.src]?.name : undefined}
              label={`Page ${i + 1}${p.src !== score.id ? ` from ${scores[p.src]?.name}` : ''}${p.out ? ', moving to a new score' : ''}`}
              onPick={() => toggle(p.key)}
              onDragStart={drag}
            />
          ) : (
            <BlankThumb key={p.key} current={picked.has(p.key)} label={`Page ${i + 1}, blank`} onPick={() => toggle(p.key)} onDragStart={drag} />
          ),
        )}
      </div>
      <div className="page-save">
        {anyOut && (
          <label className="page-save-name">
            New score's title
            <input value={newName} onChange={(e) => setNewName(e.currentTarget.value)} />
          </label>
        )}
        <button className="btn" onClick={onDone} disabled={busy}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={save} disabled={busy || isUnchanged(score, plan)}>
          {busy ? 'Saving…' : 'Save pages'}
        </button>
      </div>
    </>
  );
}

export function OverviewPanel() {
  const open = useStore((s) => s.panel === 'overview');
  const score = useStore((s) => (s.activeId ? s.scores[s.activeId] : null));
  const current = useStore((s) => (s.activeId ? s.positions[s.activeId]?.page : 1)) ?? 1;
  const paper = usePaper();
  const { setPanel, goTo } = useStore.getState();
  const gridRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (open) gridRef.current?.querySelector('.is-current')?.scrollIntoView({ block: 'center' });
    if (!open) setEditing(false);
  }, [open]);

  const { mounted, closing } = usePresence(open && !!score);
  if (!mounted || !score) return null;
  const titles = new Map(score.bookmarks.map((b) => [b.page, b.title]));

  return (
    <div className={`overview paper-${paper}${closing ? ' is-closing' : ''}`} role="dialog" aria-label={`Pages of ${score.name}`}>
      <div className="overview-head">
        <h2>{editing ? `Edit pages: ${score.name}` : score.name}</h2>
        {!editing && (
          <button className="btn order-open" onClick={() => setPanel('order')}>
            <Icon name="repeat" size={18} />
            Play order
          </button>
        )}
        {!editing && (
          <button className="btn" onClick={() => setEditing(true)}>
            <Icon name="pages" size={18} />
            Edit pages
          </button>
        )}
        <button className="icon-btn" aria-label="Close page overview" onClick={() => setPanel(null)}>
          <Icon name="close" />
        </button>
      </div>
      {editing ? (
        <PageEditor key={score.rev ?? 0} score={score} onDone={() => setEditing(false)} />
      ) : (
      <div className="overview-grid" ref={gridRef}>
        {Array.from({ length: score.pageCount }, (_, i) => i + 1).map((page) => (
          <Thumb
            key={page}
            scoreId={score.id}
            page={page}
            current={page === current}
            title={titles.get(page)}
            note={score.cutPages?.includes(page) ? 'Cut' : undefined}
            dim={score.cutPages?.includes(page)}
            onPick={() => {
              goTo(page);
              setPanel(null);
            }}
          />
        ))}
      </div>
      )}
    </div>
  );
}

const SIDES: { key: keyof Crop; label: string }[] = [
  { key: 'top', label: 'Top' },
  { key: 'bottom', label: 'Bottom' },
  { key: 'left', label: 'Left' },
  { key: 'right', label: 'Right' },
];

export function CropPanel() {
  const open = useStore((s) => s.panel === 'crop');
  const score = useStore((s) => (s.activeId ? s.scores[s.activeId] : null));
  const { mounted, closing } = usePresence(open && !!score);
  const page = useStore((s) => (s.activeId ? s.positions[s.activeId]?.page : 1)) ?? 1;
  const { setPanel, updateScore, showToast } = useStore.getState();
  const [src, setSrc] = useState('');
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState<'all' | 'page'>('all');

  useEffect(() => {
    if (!open || !score) return;
    setScope(score.pageCrops?.[page] ? 'page' : 'all');
    let cancelled = false;
    void renderPageToCanvas(score.id, page, 420).then((canvas) => {
      if (!cancelled && score.cleanUp) cleanCanvas(canvas);
      if (!cancelled) setSrc(canvas.toDataURL('image/jpeg', 0.85));
      canvas.width = canvas.height = 0;
    });
    return () => {
      cancelled = true;
    };
  }, [open, score?.id, score?.rev, page]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!mounted || !score) return null;
  const none = { top: 0, right: 0, bottom: 0, left: 0 };
  const own = score.pageCrops?.[page];
  const crop = (scope === 'page' ? own : null) ?? score.crop ?? none;
  const save = (next: Crop | null) => {
    if (scope === 'all') updateScore(score.id, { crop: next });
    else {
      const pageCrops = { ...score.pageCrops };
      if (next) pageCrops[page] = next;
      else delete pageCrops[page];
      updateScore(score.id, { pageCrops });
    }
  };
  const set = (patch: Partial<Crop>) => save({ ...crop, ...patch });

  const detect = async () => {
    setBusy(true);
    try {
      const found = scope === 'page' ? await detectCrop(score.id, score.pageCount, [page]) : await detectCrop(score.id, score.pageCount);
      save(found);
      if (!found.top && !found.bottom && !found.left && !found.right) showToast('No blank margins found.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`presence${closing ? ' is-closing' : ''}`}>
      <div className="scrim" onClick={() => setPanel(null)} />
      <div className="dialog crop-dialog" role="dialog" aria-label="Crop margins">
        <div className="drawer-head">
          <h2>Crop margins</h2>
          <button className="icon-btn" aria-label="Close" onClick={() => setPanel(null)}>
            <Icon name="close" />
          </button>
        </div>
        <p className="dialog-note">Hide the blank border so the music fills more of the screen. Markings and exports are not affected.</p>
        <div className="segments segments-inline crop-scope" role="radiogroup" aria-label="Apply to">
          <button role="radio" aria-checked={scope === 'all'} className={scope === 'all' ? 'is-on' : ''} onClick={() => setScope('all')}>
            Every page
          </button>
          <button role="radio" aria-checked={scope === 'page'} className={scope === 'page' ? 'is-on' : ''} onClick={() => setScope('page')}>
            Page {page} only
          </button>
        </div>
        <div className="crop-body">
          <div className="crop-preview">
            {src && <img src={src} alt={`Page ${page}`} />}
            <div
              className="crop-keep"
              style={{ top: `${crop.top * 100}%`, bottom: `${crop.bottom * 100}%`, left: `${crop.left * 100}%`, right: `${crop.right * 100}%` }}
            />
          </div>
          <div className="crop-controls">
            {SIDES.map(({ key, label }) => (
              <label key={key} className="slider-row">
                <span>{label}</span>
                <Slider min={0} max={0.45} step={0.002} value={crop[key]} onChange={(e) => set({ [key]: Number(e.currentTarget.value) })} />
                <output>{Math.round(crop[key] * 100)}%</output>
              </label>
            ))}
            <div className="tool-row">
              <button className="btn btn-primary" onClick={detect} disabled={busy}>
                {busy ? 'Looking…' : 'Detect margins'}
              </button>
              <button className="btn" onClick={() => save(null)}>
                {scope === 'page' ? 'Use the score’s margins' : 'Show whole page'}
              </button>
            </div>
            {scope === 'all' && Object.keys(score.pageCrops ?? {}).length > 0 && (
              <p className="dialog-note crop-own">
                {Object.keys(score.pageCrops!).length === 1 ? '1 page has' : `${Object.keys(score.pageCrops!).length} pages have`} margins of their own.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The PDF's own table of contents, if it has one. */
export function Contents({ scoreId, onPick }: { scoreId: string; onPick(page: number): void }) {
  const rev = useStore((s) => s.scores[scoreId]?.rev ?? 0);
  const [entries, setEntries] = useState<OutlineEntry[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    readOutline(scoreId)
      .then((e) => !cancelled && setEntries(e))
      .catch(() => !cancelled && setEntries([]));
    return () => {
      cancelled = true;
    };
  }, [scoreId, rev]);
  if (!entries?.length) return null;
  return (
    <>
      <h2 className="drawer-subhead">Contents</h2>
      <ul className="rows contents">
        {entries.map((e, i) => (
          <li key={i} className="row row-compact">
            <button className="row-main" style={{ paddingLeft: 6 + e.depth * 18 }} onClick={() => onPick(e.page)}>
              <span className="row-title">{e.title}</span>
              <span className="row-sub">Page {e.page}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
