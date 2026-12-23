import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useBackCloses } from '../back';
import { gestures } from '../gestures';
import { pageKey, useStore } from '../store';
import type { TempoEdit } from '../store/tempo';
import { BAR_BEATS, TEMPO_MAX, TEMPO_MIN, clampTempo, tapTempo, withTempo } from '../tempo';
import { DEFAULT_LAYER, layersOf, uid } from '../types';
import { Slider } from './Slider';

/** The card that sets a tempo mark, hanging from the mark. What it holds is kept when it closes, however it closes. */
export function TempoCard() {
  const edit = useStore((s) => s.tempoEdit);
  if (!edit) return null;
  return <Card key={edit.id ?? `${edit.page}:${edit.x}:${edit.y}`} edit={edit} />;
}

/** Put the mark on the page as the card has it: a new one, a changed one, or none when it was deleted. One step to undo. */
function saveTempo(edit: TempoEdit, remove: boolean) {
  const s = useStore.getState();
  const items = s.items[pageKey(edit.scoreId, edit.page)];
  const score = s.scores[edit.scoreId];
  if (!items || !score) return;
  const bpm = clampTempo(edit.bpm);
  if (edit.id) {
    const now = items.find((i) => i.id === edit.id);
    if (now?.type !== 'tempo') return;
    if (remove) s.commitItems(edit.scoreId, edit.page, items.filter((i) => i !== now));
    else if (now.bpm !== bpm || now.beats !== edit.beats) s.commitItems(edit.scoreId, edit.page, items.map((i) => (i === now ? withTempo(now, bpm, edit.beats) : i)));
  } else if (!remove) {
    // On the active layer, which is shown if it was hidden, like any other marking.
    const layer = score.activeLayer ?? DEFAULT_LAYER;
    if (layersOf(score).find((l) => l.id === layer)?.visible === false) s.setLayerVisible(edit.scoreId, layer, true);
    s.commitItems(edit.scoreId, edit.page, [...items, withTempo({ id: uid(), type: 'tempo', x: edit.x, y: edit.y, bpm, color: s.inkColor, layer }, bpm, edit.beats)]);
  }
}

function Card({ edit }: { edit: TempoEdit }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const page = useStore((s) => s.positions[edit.scoreId]?.page);
  const activeId = useStore((s) => s.activeId);
  const locked = useStore((s) => s.locked);
  const tool = useStore((s) => s.tool);
  const annotating = useStore((s) => s.annotating);
  // Erased, undone or deleted in another window while its card was open: there is nothing left to set.
  const gone = useStore((s) => !!edit.id && !s.items[pageKey(edit.scoreId, edit.page)]?.some((i) => i.id === edit.id));
  const { setTempoEdit } = useStore.getState();
  const done = useRef(false);
  const taps = useRef<number[]>([]);

  const close = (remove = false) => {
    if (done.current) return;
    done.current = true;
    const now = useStore.getState().tempoEdit;
    if (now) saveTempo(now, remove);
    setTempoEdit(null);
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  // Back keeps the tempo, as a tap outside does.
  useBackCloses(true, close);

  const set = (patch: { bpm?: number; beats?: number }) => {
    const now = useStore.getState().tempoEdit;
    if (now) setTempoEdit({ ...now, ...patch });
  };
  const step = (by: number) => set({ bpm: clampTempo((useStore.getState().tempoEdit?.bpm ?? edit.bpm) + by) });
  const stepRef = useRef(step);
  stepRef.current = step;
  const tap = () => {
    const tapped = tapTempo(taps.current, performance.now());
    taps.current = tapped.taps;
    if (tapped.bpm) set({ bpm: tapped.bpm });
  };

  // Below the mark, or above it when there is no room.
  useLayoutEffect(() => {
    const el = ref.current!;
    const place = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const height = window.visualViewport?.height ?? window.innerHeight;
      const { anchor } = edit;
      const below = anchor.bottom + 10;
      const top = below + h + 8 <= height ? below : anchor.top - h - 10 >= 8 ? anchor.top - h - 10 : height - h - 8;
      setAt({ left: Math.max(8, Math.min(window.innerWidth - w - 8, (anchor.left + anchor.right) / 2 - w / 2)), top: Math.max(8, top) });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    return () => observer.disconnect();
    // The mark stays where it was when the card opened.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const away = (e: PointerEvent) => {
      const target = e.target as Element;
      // A hand that comes to rest beside the stylus is not a tap elsewhere.
      if (ref.current?.contains(target) || gestures.isPalm(e.pointerType)) return;
      closeRef.current();
      // On the page that tap only closes the card: it must not also draw, turn the page or start another mark.
      if (target.closest?.('.stage') && !target.closest('.palette-wrap')) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    const key = (e: KeyboardEvent) => {
      const within = (e.target as Element | null)?.closest?.('button, select, input');
      if (e.key === 'Escape' || (e.key === 'Enter' && !within)) closeRef.current();
      else if ((e.key === '+' || e.key === '=' || e.key === 'ArrowUp') && !within) stepRef.current(1);
      else if ((e.key === '-' || e.key === 'ArrowDown') && !within) stepRef.current(-1);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
    };
  }, []);

  // A pedal or another tab moves the page away from under it. Another tool, the end of marking and the lock put it away.
  const opened = useRef({ page, activeId, tool });
  useEffect(() => {
    if (opened.current.page !== page || opened.current.activeId !== activeId || opened.current.tool !== tool || !annotating || locked) closeRef.current();
  }, [page, activeId, tool, annotating, locked]);
  useEffect(() => {
    if (gone) closeRef.current();
  }, [gone]);

  // A bar from somewhere else that the list does not have is still offered while the mark has it.
  const bars = edit.beats && !BAR_BEATS.includes(edit.beats) ? [...BAR_BEATS, edit.beats].sort((a, b) => a - b) : BAR_BEATS;
  // A palm resting beside the stylus must not press a button, as on the palette.
  const palm = useRef(false);

  return (
    <div
      ref={ref}
      className="tempo-card tool"
      role="dialog"
      aria-label="Tempo mark"
      style={at ?? { opacity: 0 }}
      onPointerDownCapture={(e) => (palm.current = gestures.isPalm(e.pointerType))}
      onClickCapture={(e) => {
        if (!palm.current) return;
        palm.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      <div className="tempo">
        <button className="tempo-step" aria-label="Slower" onClick={() => step(-1)}>
          −
        </button>
        <output className="tempo-value" aria-live="off">
          {edit.bpm}
          <small>beats per minute</small>
        </output>
        <button className="tempo-step" aria-label="Faster" onClick={() => step(1)}>
          +
        </button>
      </div>
      <Slider min={TEMPO_MIN} max={TEMPO_MAX} value={edit.bpm} aria-label="Tempo" onChange={(e) => set({ bpm: Number(e.currentTarget.value) })} />
      <button className="btn tempo-tap" onClick={tap}>
        Tap tempo
      </button>
      <div className="tool-row">
        <label>
          Beats in a bar
          {/* Not set: the mark plays in whatever bar the metronome is set to. */}
          <select value={edit.beats ?? 0} onChange={(e) => set({ beats: Number(e.currentTarget.value) || undefined })}>
            <option value={0}>Not set</option>
            {bars.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="note-actions">
        <button className="btn" onClick={() => close(true)}>
          {edit.id ? 'Delete' : 'Cancel'}
        </button>
        <button className="btn btn-primary" onClick={() => close()}>
          Done
        </button>
      </div>
    </div>
  );
}
