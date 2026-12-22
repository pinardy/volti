import { moveItem } from '../geometry';
import { gestureKnown, moment } from '../hints';
import { rebase } from '../merge';
import { pageKey } from '../turning';
import { DEFAULT_LAYER, uid, type Item } from '../types';
import type { Slice } from './state';

interface UndoStep {
  page: number;
  before: Item[];
  after: Item[];
}

export interface Selection {
  scoreId: string;
  page: number;
  ids: string[];
}

export interface MarkingsSlice {
  items: Record<string, Item[]>;
  history: Record<string, { undo: UndoStep[]; redo: UndoStep[] }>;
  selection: Selection | null;
  /** Copied markings (and snipped page pieces), in the coordinates of the page they came from. */
  clipboard: Item[] | null;
  /** Page the clipboard came from, so pasting back onto it offsets the copy. */
  clipboardFrom: string | null;

  loadItems(scoreId: string, page: number): Promise<void>;
  /** Save a page's markings. `from` is what `items` was made from, when that may not be what is on the page by now. */
  commitItems(scoreId: string, page: number, items: Item[], from?: Item[]): void;
  /** `by` the button on the palette, the long way round. Otherwise it was two fingers or a key. */
  undo(by?: 'button'): void;
  redo(): void;
  setSelection(selection: Selection | null): void;
  copySelection(): void;
  deleteSelection(): void;
  duplicateSelection(): void;
  setClipboard(items: Item[], from: string): void;
  /** Paste the clipboard onto the current page and select it. */
  paste(): void;
}

export const markingsSlice: Slice<MarkingsSlice> = (set, get, { keeper }) => {
  /**
   * Take the last step back, or make it again. Only markings that are still as the step left them are touched, so what
   * another window did since stays. A step with nothing left to do is passed over. When a step is about a page that has not been
   * read yet, nothing is done and the page is given back.
   */
  const retrace = (scoreId: string, steps: UndoStep[], back: boolean): { rest: UndoStep[]; step: UndoStep | null } | number => {
    for (let n = steps.length; n > 0; n--) {
      const step = steps[n - 1];
      if (!keeper.isLoaded(scoreId, step.page)) return step.page;
      const now = get().items[pageKey(scoreId, step.page)];
      const items = back ? rebase(now, step.after, step.before, true) : rebase(now, step.before, step.after, true);
      if (items === now) continue;
      applyStep(scoreId, step, now, items);
      return { rest: steps.slice(0, n - 1), step };
    }
    return { rest: [], step: null };
  };

  /** Undo or redo, once the page it is about has been read. */
  const takeStep = (back: boolean) => {
    const { activeId, history } = get();
    const h = activeId ? history[activeId] : undefined;
    const steps = back ? h?.undo : h?.redo;
    if (!activeId || !h || !steps?.length) return;
    const taken = retrace(activeId, steps, back);
    if (typeof taken === 'number') {
      void keeper.loadPage(activeId, taken).then(() => {
        if (keeper.isLoaded(activeId, taken) && get().activeId === activeId) takeStep(back);
      });
      return;
    }
    const other = back ? h.redo : h.undo;
    const others = taken.step ? [...other, taken.step] : other;
    set((s) => ({ history: { ...s.history, [activeId]: back ? { undo: taken.rest, redo: others } : { undo: others, redo: taken.rest } } }));
  };

  const applyStep = (scoreId: string, step: UndoStep, before: Item[], items: Item[]) => {
    set((s) => ({ items: { ...s.items, [pageKey(scoreId, step.page)]: items } }));
    keeper.savePage(scoreId, step.page, before, items);
    const position = get().positions[scoreId];
    const visible = position && (position.page === step.page || (get().spread && Math.abs(position.page - step.page) <= 1));
    if (!visible) get().setPosition(scoreId, { page: step.page, half: false });
  };

  return {
    items: {},
    history: {},
    selection: null,
    clipboard: null,
    clipboardFrom: null,

    loadItems: (scoreId, page) => keeper.loadPage(scoreId, page),

    commitItems(scoreId, page, items, from) {
      keeper.startPage(scoreId, page);
      const key = pageKey(scoreId, page);
      const before = get().items[key];
      const after = rebase(before, from ?? before, items);
      if (after === before) return;
      const past = get().history[scoreId]?.undo ?? [];
      set((s) => ({
        items: { ...s.items, [key]: after },
        history: { ...s.history, [scoreId]: { undo: [...past, { page, before, after }].slice(-100), redo: [] } },
      }));
      keeper.savePage(scoreId, page, before, after);
    },

    undo(by) {
      takeStep(true);
      if (by) moment('undoButton');
      else gestureKnown('undo');
    },
    redo: () => takeStep(false),

    setSelection(selection) {
      set({ selection: selection && selection.ids.length ? selection : null });
    },

    copySelection() {
      const sel = get().selection;
      if (!sel) return;
      const items = (get().items[pageKey(sel.scoreId, sel.page)] ?? []).filter((i) => sel.ids.includes(i.id));
      if (items.length) {
        set({ clipboard: items, clipboardFrom: pageKey(sel.scoreId, sel.page) });
        get().showToast(items.length === 1 ? 'Copied 1 marking' : `Copied ${items.length} markings`);
      }
    },

    deleteSelection() {
      const sel = get().selection;
      if (!sel) return;
      const items = get().items[pageKey(sel.scoreId, sel.page)] ?? [];
      get().commitItems(sel.scoreId, sel.page, items.filter((i) => !sel.ids.includes(i.id)));
      set({ selection: null });
    },

    duplicateSelection() {
      const sel = get().selection;
      if (!sel) return;
      const items = get().items[pageKey(sel.scoreId, sel.page)] ?? [];
      const copies = items.filter((i) => sel.ids.includes(i.id)).map((i) => ({ ...moveItem(i, 12, 12), id: uid() }));
      get().commitItems(sel.scoreId, sel.page, [...items, ...copies]);
      set({ selection: { ...sel, ids: copies.map((c) => c.id) } });
    },

    setClipboard(items, from) {
      set({ clipboard: items.length ? items : null, clipboardFrom: from });
    },

    paste() {
      const { clipboard, clipboardFrom, activeId, positions, spread } = get();
      if (!clipboard || !activeId) return;
      const pos = positions[activeId] ?? { page: 1, half: false };
      const page = spread ? pos.page - ((pos.page - 1) % 2) : pos.page;
      const key = pageKey(activeId, page);
      const items = get().items[key] ?? [];
      // Paste in place; on the page it came from, offset a little so the copy is visible.
      const overlaps = clipboardFrom === key;
      const layer = get().scores[activeId]?.activeLayer ?? DEFAULT_LAYER;
      const pasted = clipboard.map((c) => ({ ...(overlaps ? moveItem(c, 12, 12) : c), id: uid(), layer }));
      get().commitItems(activeId, page, [...items, ...pasted]);
      set({ selection: { scoreId: activeId, page, ids: pasted.map((p) => p.id) }, tool: 'select', lastExtra: 'select', annotating: true, quickInk: false });
    },
  };
};
