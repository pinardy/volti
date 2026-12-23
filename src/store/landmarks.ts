import { gestureKnown } from '../hints';
import { pageSize } from '../pdf';
import { findPlace } from '../places';
import { uid, type Bookmark, type Flag, type JumpLink, type PagePoint, type Place } from '../types';
import type { Slice } from './state';

export interface LandmarksSlice {
  pendingLink: (PagePoint & { scoreId: string; label: string }) | null;

  addBookmark(title: string): void;
  removeBookmark(id: string): void;
  renameBookmark(id: string, title: string): void;
  startLink(point: PagePoint): void;
  setLinkLabel(label: string): void;
  completeLink(target: PagePoint): void;
  cancelLink(): void;
  removeLink(scoreId: string, id: string): void;
  followLink(scoreId: string, link: JumpLink): void;
  /** Mark where a bar or letter is, or rename (with the same id) or remove (with no label) one that is marked. */
  putPlace(scoreId: string, place: Place): void;
  /** Go to a bar, a letter or a page by name. Tells whether there was anywhere to go. */
  /** Add the places whose names the score does not have yet. */
  addPlaces(scoreId: string, places: Place[]): void;
  goToPlace(query: string): Promise<boolean>;
  /** Go to a bar or letter that is marked, and point it out on its page. */
  showPlace(scoreId: string, place: PagePoint): void;
  /** Cut a whole page, so turning skips it, or play it again. `quiet`: from a button that shows it and undoes it itself. */
  setPageCut(scoreId: string, page: number, cut: boolean, quiet?: boolean): void;
  /** Flag a spot to practise later. */
  addFlag(scoreId: string, spot: PagePoint): void;
  updateFlag(scoreId: string, id: string, patch: Partial<Pick<Flag, 'text' | 'done'>>): void;
  removeFlags(scoreId: string, ids: string[]): void;
  /** Open the score a flag is in, at the flag. */
  openFlag(scoreId: string, id: string): void;
}

/** What is marked for finding the way in a score: bookmarks, jump links, places, flags and cut pages. */
export const landmarksSlice: Slice<LandmarksSlice> = (set, get, { saveScore }) => ({
  pendingLink: null,

  addBookmark(title) {
    const { activeId, scores, positions } = get();
    if (!activeId) return;
    const page = positions[activeId]?.page ?? 1;
    const bookmark: Bookmark = { id: uid(), page, title: title.trim() || `Page ${page}` };
    const bookmarks = [...scores[activeId].bookmarks, bookmark].sort((a, b) => a.page - b.page);
    saveScore(activeId, { bookmarks });
  },

  removeBookmark(id) {
    const { activeId, scores } = get();
    if (activeId) saveScore(activeId, { bookmarks: scores[activeId].bookmarks.filter((b) => b.id !== id) });
  },

  renameBookmark(id, title) {
    const { activeId, scores } = get();
    if (activeId && title.trim()) saveScore(activeId, { bookmarks: scores[activeId].bookmarks.map((b) => (b.id === id ? { ...b, title: title.trim() } : b)) });
  },

  startLink(point) {
    const { activeId } = get();
    if (activeId) set({ pendingLink: { ...point, scoreId: activeId, label: '' } });
  },

  setLinkLabel(label) {
    const pending = get().pendingLink;
    if (pending) set({ pendingLink: { ...pending, label } });
  },

  completeLink(target) {
    const pending = get().pendingLink;
    if (!pending) return;
    const score = get().scores[pending.scoreId];
    if (score) {
      const link: JumpLink = {
        id: uid(),
        label: pending.label.trim(),
        from: { page: pending.page, x: pending.x, y: pending.y },
        to: target,
      };
      saveScore(score.id, { links: [...score.links, link] });
      get().showToast(`Jump link added: page ${link.from.page} to page ${link.to.page}`);
    }
    set({ pendingLink: null });
  },

  cancelLink() {
    set({ pendingLink: null });
  },

  removeLink(scoreId, id) {
    const score = get().scores[scoreId];
    if (score) saveScore(scoreId, { links: score.links.filter((l) => l.id !== id) });
  },

  followLink(scoreId, link) {
    get().showSpot(scoreId, link.to);
  },

  putPlace(scoreId, place) {
    const score = get().scores[scoreId];
    if (!score) return;
    const others = (score.places ?? []).filter((p) => p.id !== place.id);
    const label = place.label.trim();
    saveScore(scoreId, { places: label ? [...others, { ...place, label: /^([a-z])\1?$/i.test(label) ? label.toUpperCase() : label }] : others });
  },

  addPlaces(scoreId, places) {
    const had = get().scores[scoreId]?.places ?? [];
    const fresh = places.filter((p) => !had.some((h) => h.label === p.label));
    if (get().scores[scoreId] && fresh.length) saveScore(scoreId, { places: [...had, ...fresh] });
  },

  async goToPlace(query) {
    const { activeId, scores, positions } = get();
    const score = activeId ? scores[activeId] : null;
    if (!score) return false;
    const found = await findPlace(score.places ?? [], query, positions[score.id]?.page ?? 1, score.pageCount, async (page) => (await pageSize(score.id, page)).h);
    if (!found || get().activeId !== score.id) return !!found;
    // The place may be near the top of the page, where the bars would cover it.
    if (get().settings.autoHideBars) set({ barsVisible: false });
    if (found.spot) get().showSpot(score.id, { page: found.page, x: found.spot.x, y: found.spot.y });
    else get().goTo(found.page);
    if (found.hint) get().showToast(found.hint);
    return true;
  },

  showPlace(scoreId, { page, x, y }) {
    // The place may be near the top or the bottom of the page, where the bars would cover it.
    if (get().settings.autoHideBars) set({ barsVisible: false });
    get().showSpot(scoreId, { page, x, y });
  },

  setPageCut(scoreId, page, cut, quiet) {
    const score = get().scores[scoreId];
    if (!score) return;
    const others = (score.cutPages ?? []).filter((p) => p !== page);
    if (cut && others.length >= score.pageCount - 1) return get().showToast('This is the only page left that is not cut.');
    saveScore(scoreId, { cutPages: cut ? [...others, page].sort((a, b) => a - b) : others });
    if (!quiet) get().showToast(cut ? `Page ${page} is cut. Turning pages skips it.` : `Page ${page} is played again.`, { label: 'Undo', run: () => get().setPageCut(scoreId, page, !cut) });
  },

  addFlag(scoreId, { page, x, y }) {
    const score = get().scores[scoreId];
    if (!score) return;
    gestureKnown('flag');
    const flag: Flag = { id: uid(), page, x, y, at: Date.now() };
    saveScore(scoreId, { flags: [...(score.flags ?? []), flag] });
    get().showToast('Flagged to practise. Tap the flag to add a few words.', { label: 'Undo', run: () => get().removeFlags(scoreId, [flag.id]) });
  },

  updateFlag(scoreId, id, patch) {
    const score = get().scores[scoreId];
    if (score) saveScore(scoreId, { flags: (score.flags ?? []).map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  },

  removeFlags(scoreId, ids) {
    const score = get().scores[scoreId];
    if (score) saveScore(scoreId, { flags: (score.flags ?? []).filter((f) => !ids.includes(f.id)) });
  },

  openFlag(scoreId, id) {
    const flag = get().scores[scoreId]?.flags?.find((f) => f.id === id);
    if (!flag) return;
    const here = get().activeId === scoreId;
    if (!here) get().openScore(scoreId);
    if (get().settings.autoHideBars) set({ barsVisible: false });
    set({ panel: null });
    get().showSpot(scoreId, { page: flag.page, x: flag.x, y: flag.y });
    // Coming from another score, there is no place in this one to go back to.
    if (!here) get().dropWayBack();
  },
});
