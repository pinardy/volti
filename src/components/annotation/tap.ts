import { hits } from '../../geometry';
import { nextLabel } from '../../places';
import { MEDIUM, STAMP_SIZES, TEXT_SIZES, moveItem, scaleItem, useStore } from '../../store';
import { uid, type Item } from '../../types';
import { topmostAt } from '../../whiteout';
import type { AnnotationContext, Spot } from './context';
import { commit, tag } from './page';
import { flagAt, linkAt, noteAt, openFlag, openNote, openTempo, savePlace, tempoAt, toggleTempo } from './targets';

/**
 * Taps are recognised on pointer-up rather than on "click": browsers swallow
 * the click that follows a quick swipe, which would make page turns feel flaky.
 * Returns true when the tap was used here (so the viewer must not turn the page).
 */
export const handleTap = (ctx: AnnotationContext, p: Spot) => {
  const { scoreId, page, markScale, itemsRef, closingEditor, placing, setPlacing, setEditor } = ctx;
  const s = useStore.getState();
  if (s.pendingLink) {
    s.completeLink({ page, x: p.x, y: p.y });
    return true;
  }
  const link = linkAt(ctx, p);
  if (link) {
    if (s.annotating && s.tool === 'eraser') s.removeLink(scoreId, link.id);
    else s.followLink(scoreId, link);
    return true;
  }
  const note = noteAt(ctx, p);
  if (note && !s.locked && (!s.annotating || s.tool === 'note')) {
    openNote(ctx, p, note.id);
    return true;
  }
  // A tempo mark starts the metronome, and stops it again. Under the lock it does nothing: the tap turns the page as anywhere else.
  const tempo = tempoAt(ctx, p);
  if (tempo && !s.annotating && !s.locked) {
    toggleTempo(ctx, tempo);
    return true;
  }
  const flag = flagAt(ctx, p);
  if (flag && !s.annotating && !s.locked) {
    openFlag(ctx, flag);
    return true;
  }
  if (!s.annotating) return false;
  if (s.tool === 'place') {
    // A tap beside a box that is open keeps what is in it and starts the next, so a whole score is marked in one go.
    savePlace(ctx);
    const all = useStore.getState().scores[scoreId]?.places ?? [];
    const hit = all.find((x) => x.page === page && x.id !== placing?.id && Math.hypot(p.x - x.x, p.y - x.y) <= Math.max(14, 20 * p.perPx));
    setPlacing(hit ?? { id: uid(), page, x: p.x, y: p.y, label: nextLabel(all, { page, x: p.x, y: p.y }) });
    return true;
  }
  if (s.tool === 'note') {
    openNote(ctx, p, null);
    return true;
  }
  if (s.tool === 'tempo') {
    openTempo(ctx, p, tempo ?? null);
    return true;
  }
  if (s.tool === 'select') {
    const hit = topmostAt(itemsRef.current, p.x, p.y, 5 * p.perPx);
    s.setSelection(hit ? { scoreId, page, ids: [hit.id] } : null);
    // A tempo mark is set where it is selected: there is nothing else to tap it for.
    if (hit?.type === 'tempo') openTempo(ctx, p, hit);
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
      const placed = custom.items.map((i) => tag(ctx, { ...moveItem(scaleItem(i, k, 0, 0), p.x, p.y), id: uid() }));
      commit(ctx, [...itemsRef.current, ...placed]);
      return true;
    }
    const stamp: Item = tag(ctx, { id: uid(), type: 'stamp', kind: s.stampKind, x: p.x, y: p.y, size: STAMP_SIZES[s.sizes.stamp] * markScale, color: s.inkColor });
    commit(ctx, [...itemsRef.current, stamp]);
    return true;
  }
  if (s.tool === 'link') {
    s.startLink({ page, x: p.x, y: p.y });
    return true;
  }
  return false;
};
