import type { PointerEvent as ReactPointerEvent } from 'react';
import { bounds, hits } from '../../geometry';
import { gestures } from '../../gestures';
import { NOTE_SIZE, useStore } from '../../store';
import { playingFrom, startingTempo, tempoShape } from '../../tempo';
import type { Flag, Item, TempoItem } from '../../types';
import type { AnnotationContext, Spot } from './context';
import { toPage } from './page';

/** Holding a finger still this long on the page, while reading, flags the spot. */
const FLAG_MS = 600;
/** Not this close to the sides of the screen, where a thumb holding the tablet rests, nor with more than a fingertip. */
const FLAG_EDGE = 28;
const FLAG_CONTACT = 80;

export const linkAt = ({ page, linksRef }: AnnotationContext, p: Spot) => {
  const reach = Math.max(16, 22 * p.perPx);
  return linksRef.current.find((link) => link.from.page === page && Math.hypot(p.x - link.from.x, p.y - link.from.y) <= reach);
};

export const flagAt = ({ page, flags }: AnnotationContext, p: Spot) => flags.find((f) => f.page === page && !f.done && Math.hypot(p.x - f.x - 4, p.y - f.y + 8) <= Math.max(14, 20 * p.perPx));

export const noteAt = ({ itemsRef }: AnnotationContext, p: Spot) => [...itemsRef.current].reverse().find((item) => item.type === 'note' && hits(item, p.x, p.y, 8 * p.perPx));

export const tempoAt = ({ itemsRef }: AnnotationContext, p: Spot) => [...itemsRef.current].reverse().find((item): item is Item & TempoItem => item.type === 'tempo' && hits(item, p.x, p.y, 8 * p.perPx));

/** Start the metronome from a tempo mark, or stop it when it is playing from this one. */
export const toggleTempo = ({ scoreId, page }: AnnotationContext, mark: TempoItem) => {
  const s = useStore.getState();
  const on = s.tempoPlaying?.id === mark.id && s.tempoPlaying.scoreId === scoreId;
  s.playTempo(on ? null : playingFrom(scoreId, page, mark));
};

/** Open the card that sets a tempo mark: this one, or a new one at this spot. It hangs from the mark, as a note's card does. */
export const openTempo = ({ scoreId, page, pt, svgRef, markScale }: AnnotationContext, p: { x: number; y: number }, mark: TempoItem | null) => {
  const s = useStore.getState();
  const bpm = mark?.bpm ?? startingTempo(s.scores[scoreId]);
  const { x, y } = mark ?? p;
  const b = tempoShape({ x, y, bpm, scale: mark ? mark.scale : markScale }).box;
  const rect = svgRef.current!.getBoundingClientRect();
  const k = rect.width / pt.w;
  s.setTempoEdit({ scoreId, page, id: mark?.id ?? null, x, y, bpm, ...(mark?.beats ? { beats: mark.beats } : {}), anchor: { left: rect.left + b.x0 * k, top: rect.top + b.y0 * k, right: rect.left + b.x1 * k, bottom: rect.top + b.y1 * k } });
};

/** Press and hold a finger on the spot that went wrong, and it is flagged: no bars, no tools, no stylus. */
export const holdToFlag = (ctx: AnnotationContext, e: ReactPointerEvent) => {
  const { scoreId, page, svgRef, press, flagTimer, flagged } = ctx;
  window.clearTimeout(flagTimer.current);
  const at = { clientX: e.clientX, clientY: e.clientY };
  const { pointerId } = e;
  if (Math.max(e.width, e.height) > FLAG_CONTACT || at.clientX < FLAG_EDGE || at.clientX > window.innerWidth - FLAG_EDGE) return;
  flagTimer.current = window.setTimeout(() => {
    if (press.current?.pointerId !== pointerId || gestures.pinching || !svgRef.current) return;
    press.current = null;
    flagged.current = pointerId;
    const p = toPage(ctx, at);
    navigator.vibrate?.(15);
    useStore.getState().addFlag(scoreId, { page, x: p.x, y: p.y });
  }, FLAG_MS);
};

/** Open the words that go with a flag. */
export const openFlag = ({ scoreId, page, pt, svgRef }: AnnotationContext, flag: Flag) => {
  const rect = svgRef.current!.getBoundingClientRect();
  const k = rect.width / pt.w;
  const x = rect.left + flag.x * k;
  const y = rect.top + flag.y * k;
  useStore.getState().setOpenNote({ kind: 'flag', scoreId, page, id: flag.id, x: flag.x, y: flag.y, anchor: { left: x, top: y - 18 * k, right: x + 12 * k, bottom: y } });
};

/** Unfold a note, or start a new one at this spot. Its card (NoteCard) hangs from the icon. */
export const openNote = ({ scoreId, page, pt, svgRef, itemsRef }: AnnotationContext, p: { x: number; y: number }, id: string | null) => {
  const item = id ? itemsRef.current.find((i) => i.id === id) : undefined;
  const b = item ? bounds(item) : { x0: p.x - NOTE_SIZE / 2, y0: p.y - NOTE_SIZE / 2, x1: p.x + NOTE_SIZE / 2, y1: p.y + NOTE_SIZE / 2 };
  const rect = svgRef.current!.getBoundingClientRect();
  const k = rect.width / pt.w;
  useStore.getState().setOpenNote({ kind: 'note', scoreId, page, id, x: p.x, y: p.y, anchor: { left: rect.left + b.x0 * k, top: rect.top + b.y0 * k, right: rect.left + b.x1 * k, bottom: rect.top + b.y1 * k } });
};

/** Keep what was typed for the bar or letter being named, and close its box. */
export const savePlace = ({ scoreId, placing, placeInput, setPlacing }: AnnotationContext) => {
  if (placing && placeInput.current) useStore.getState().putPlace(scoreId, { ...placing, label: placeInput.current.value });
  setPlacing(null);
};
