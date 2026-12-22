import { create } from 'zustand';
import * as db from './db';
import { scrollBus } from './gestures';
import { PasswordDeclined, forgetDoc, inspectPdf, loadDoc, pageSize, releaseDoc } from './pdf';
import { findPlace } from './places';
import { carriesOn } from './carry';
import { forgetCover } from './covers';
import { rebase } from './merge';
import { recallSession, rememberSession } from './session';
import { STAMP_BY_KIND } from './stamps';
import { createKeeper, type Shown } from './sync';
import { DEFAULT_LAYER, layerOf, layersOf, uid, type CustomStamp, type Layer, type Bookmark, type EraserMode, type Item, type JumpLink, type PagePoint, type Position, type Score, type Setlist, type Settings, type ShapeKind, type Tool, type Flag, type Place } from './types';

export const INK_COLORS = ['#1f2023', '#c8362b', '#2456c9', '#1d8a4e', '#8a3fc9'];
export const HIGHLIGHT_COLORS = ['#ffd60a', '#ff9a3d', '#62d874', '#5cbcff', '#ff7ab8'];
/** Five sizes for each tool, smallest first. The middle three are the sizes there used to be. */
export const PEN_WIDTHS = [0.7, 1.1, 2, 3.4, 5.4];
export const HIGHLIGHT_WIDTHS = [5, 8, 13, 20, 30];
export const TEXT_SIZES = [8, 10, 14, 20, 28];
export const STAMP_SIZES = [10, 13, 18, 26, 36];
/** Eraser reach in screen pixels; erasing part of a line uses two thirds of it. */
export const ERASER_RADII = [5, 7, 9, 14, 22];
export const SIZE_NAMES = ['Extra small', 'Small', 'Medium', 'Large', 'Extra large'];
export const MEDIUM = 2;

/** The tools whose markings come in sizes. Each remembers its own. */
/** The tools whose lines can be made fainter. */
export type FadingTool = 'pen' | 'highlighter' | 'shape';
export const isFading = (tool: Tool): tool is FadingTool => tool === 'pen' || tool === 'highlighter' || tool === 'shape';
export const MIN_OPACITY = 0.2;
/** Width of a note's icon, in points, before the score's marking size. */
export const NOTE_SIZE = 18;

export type SizedTool = 'pen' | 'highlighter' | 'eraser' | 'shape' | 'text' | 'stamp';
export const isSized = (tool: Tool): tool is SizedTool => !['select', 'snip', 'link', 'note', 'cut', 'place', 'carry'].includes(tool);
/** Tools whose marks take the colour in hand. Select does so only for what is selected. */
export const takesColour = (tool: Tool) => !['eraser', 'snip', 'link', 'note', 'cut', 'place', 'carry'].includes(tool);
/** The tools for a quick mark in rehearsal. They keep fixed places on the palette; the rest share one. */
const SETUP_TOOLS: Tool[] = ['cut', 'place', 'carry'];
export const isQuickTool = (tool: Tool) => tool === 'pen' || tool === 'highlighter' || tool === 'eraser';
/** Stamps offered before any have been chosen, and how many recent ones are kept. */
const STARTER_STAMPS = ['accent', 'breath', 'cresc', 'dim', 'sharp', 'watch'];
export const MAX_RECENT_STAMPS = 6;
/** When each stamp was last chosen in this visit. */
const stampUsedAt = new Map<string, number>();
/**
 * The recent stamps with this one among them. The others keep their places, so the row can be
 * learned by position: a newcomer takes a free place, or else that of the stamp unused the longest.
 */
function withRecentStamp(recent: string[], kind: string): string[] {
  stampUsedAt.set(kind, Date.now());
  if (recent.includes(kind)) return recent;
  if (recent.length < MAX_RECENT_STAMPS) return [...recent, kind];
  let oldest = recent.length - 1;
  for (let i = recent.length - 1; i >= 0; i--) if ((stampUsedAt.get(recent[i]) ?? 0) < (stampUsedAt.get(recent[oldest]) ?? 0)) oldest = i;
  return recent.map((r, i) => (i === oldest ? kind : r));
}

const DEFAULT_SETTINGS: Settings = { twoPages: true, halfTurns: false, continueTabs: true, stylusOnly: true, paper: 'white', layout: 'pages', theme: 'dark', autoHideBars: true, penStarts: true, paletteDock: 'bottom', librarySort: 'name', tuningA: 440, countIn: false, silentBeat: false };

let stylusHints = 0;

/** A readable title from a file name: "Cello-Suite_No-1.pdf" becomes "Cello Suite No 1". */
export function titleFromFile(fileName: string) {
  const base = fileName.replace(/\.pdf$/i, '');
  // Dashes stand in for spaces only when the name has no real ones ("Saint-Saëns The Swan" keeps its dash).
  const name = base.replace(/\s/.test(base) ? /_+/g : /[_-]+/g, ' ');
  return name.replace(/\s+/g, ' ').trim() || fileName;
}

/** File names that say nothing about the music, such as "scan0003" or "IMSLP12345". */
const EMPTY_NAME = /^(scan|img|image|doc|document|untitled|file|imslp|pdf|new)?[\s\d().-]*$/i;
/** PDF titles and authors left behind by software, not written by a person. */
const SOFTWARE_TEXT = /untitled|microsoft word|\bscan|\b(user|admin|owner|unknown)\b|@|\.(pdf|docx?|mus|musx|sib|mscz|indd)$/i;
const written = (text: string) => text.length >= 2 && text.length <= 80 && !SOFTWARE_TEXT.test(text);

/** Scores deleted moments ago: each entry finishes the deletion, unless it is undone first. */
const pendingDeletes = new Map<string, { commit(): void; cancel(): void }>();
const UNDO_MS = 7000;

/** Finish every deletion that is still waiting for a possible undo. */
export function flushDeletes() {
  [...pendingDeletes.values()].forEach(({ commit }) => commit());
}

function moved<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

const without = <T,>(record: Record<string, T>, key: string): Record<string, T> => Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
/** Let go of a score's markings and undo steps. */
const withoutPages = (s: Pick<State, 'items' | 'history'>, scoreId: string) => ({ items: Object.fromEntries(Object.entries(s.items).filter(([k]) => !k.startsWith(`${scoreId}:`))), history: without(s.history, scoreId) });

export const pageKey = (scoreId: string, page: number) => `${scoreId}:${page}`;

/** The next page that is played after (or before) this one, passing over pages that are cut. Null when there is none. */
export function pageBeside(page: number, dir: 1 | -1, count: number, cut: readonly number[] = []): number | null {
  for (let p = page + dir; p >= 1 && p <= count; p += dir) if (!cut.includes(p)) return p;
  return null;
}

/**
 * Where a page turn lands within a score, or null at its first or last page (where the turn
 * carries on into the next tab instead). The viewer uses this too, to draw those pages ahead of the turn.
 * Pages that are cut are passed over. Of two pages side by side, both have to be.
 * A page whose last bars are carried over (`carried`) turns in one go, never by half: the next page shows those bars itself.
 */
export function turned(pos: Position, dir: 1 | -1, count: number, spread: boolean, halfTurns: boolean, cut: readonly number[] = [], carried: (page: number) => boolean = () => false): Position | null {
  const at = (page: number | null, half = false) => (page === null ? null : { page, half });
  if (spread) {
    const left = pos.page - ((pos.page - 1) % 2);
    const beside = pageBeside(dir === 1 ? left + 1 : left, dir, count, cut);
    return beside === null ? null : at(beside - ((beside - 1) % 2));
  }
  const next = pageBeside(pos.page, dir, count, cut);
  if (halfTurns) {
    if (dir === 1) return pos.half || next === null || carried(pos.page) ? at(next) : at(pos.page, true);
    return pos.half ? at(pos.page) : at(next, next === null || !carried(next));
  }
  return at(next);
}

/** Tells whether the last bars of a page are carried over to the next, for a score's pages whose markings are loaded (those on screen and next to them). */
export const carriedFrom = (scoreId: string) => (page: number) => {
  const { scores, items } = useStore.getState();
  const hidden = new Set(layersOf(scores[scoreId] ?? {}).filter((l) => !l.visible).map((l) => l.id));
  return carriesOn(items[pageKey(scoreId, page)], hidden).length > 0;
};

/** Where a score is entered: its first page that is played, or coming from behind its last. */
const firstPlayed = (score: Score, dir: 1 | -1) => (dir === 1 ? pageBeside(0, 1, score.pageCount, score.cutPages) : pageBeside(score.pageCount + 1, -1, score.pageCount, score.cutPages)) ?? 1;

export interface ToastAction {
  label: string;
  run(): void;
}

interface UndoStep {
  page: number;
  before: Item[];
  after: Item[];
}

type Panel = 'library' | 'search' | 'marks' | 'overview' | 'crop' | 'scan' | 'layers' | 'pages' | 'goto' | 'flags' | null;

export interface Selection {
  scoreId: string;
  page: number;
  ids: string[];
}

/** Move an item by dx, dy points. */
export function moveItem(item: Item, dx: number, dy: number): Item {
  if (item.type === 'stroke') return { ...item, points: item.points.map((n, i) => n + (i % 2 ? dy : dx)) };
  return { ...item, x: item.x + dx, y: item.y + dy };
}

/** Scale an item by k around the point (ox, oy). */
export function scaleItem(item: Item, k: number, ox: number, oy: number): Item {
  const sx = (x: number) => ox + (x - ox) * k;
  const sy = (y: number) => oy + (y - oy) * k;
  if (item.type === 'stroke') return { ...item, width: item.width * k, points: item.points.map((n, i) => (i % 2 ? sy(n) : sx(n))) };
  if (item.type === 'image' || item.type === 'cut' || item.type === 'carry') return { ...item, x: sx(item.x), y: sy(item.y), w: item.w * k, h: item.h * k };
  return { ...item, x: sx(item.x), y: sy(item.y), size: item.size * k };
}

export interface State {
  ready: boolean;
  scores: Record<string, Score>;
  setlists: Setlist[];
  /** Every folder by name, including empty ones. A score is in a folder when the name is among its tags. */
  folders: string[];
  /** The metronome or drone is sounding, so the practice tools stay alive while their card is closed. */
  toolsBusy: boolean;
  /** The beat the running metronome is on, for showing it outside the card. Null while it is stopped. */
  toolsBeat: { n: number; beat: number; beats: number; countIn: boolean } | null;
  tabs: string[];
  activeId: string | null;
  positions: Record<string, Position>;
  /** The viewer is currently showing two pages side by side. */
  spread: boolean;
  settings: Settings;
  items: Record<string, Item[]>;
  history: Record<string, { undo: UndoStep[]; redo: UndoStep[] }>;
  annotating: boolean;
  /**
   * Annotating was started by the stylus touching the page, not by the Annotate button.
   * Such a session ends by itself on a page turn or after a pause, unless another tool is picked up.
   */
  quickInk: boolean;
  startQuickInk(): void;
  endQuickInk(): void;
  tool: Tool;
  /** The tool last chosen from the palette's More menu. It keeps a place on the palette. */
  lastExtra: Tool;
  /** Stamps chosen lately, offered first. Each keeps its place in the row until another replaces it. */
  recentStamps: string[];
  inkColor: string;
  highlightColor: string;
  sizes: Record<SizedTool, number>;
  /** How strongly each tool's lines show, from MIN_OPACITY to 1. */
  opacities: Record<FadingTool, number>;
  setOpacity(opacity: number): void;
  /** Colours picked beyond the built-in ones, most recent first. Shared by ink and highlighter. */
  customColors: string[];
  addCustomColor(color: string): void;
  /** The three colours kept on the palette, for ink and for the highlighter. Their places never change, only what is in them. */
  inkSlots: string[];
  highlightSlots: string[];
  stampKind: string;
  panel: Panel;
  toolsOpen: boolean;
  barsVisible: boolean;
  pendingLink: (PagePoint & { scoreId: string; label: string }) | null;
  /** A spot on the page to point out for a moment: where a jump landed, or the words that were searched for (`box`). */
  flash: (PagePoint & { scoreId: string; at: number; box?: { w: number; h: number } }) | null;
  /** Go to a page and point out a spot on it. */
  showSpot(scoreId: string, spot: PagePoint & { box?: { w: number; h: number } }): void;
  /** The note that is open: one on the page, or (without an id) a new one about to be written at that spot. Or the words that go with a flag. */
  openNote: (PagePoint & { kind: 'note' | 'flag'; scoreId: string; id: string | null; anchor: { left: number; top: number; right: number; bottom: number } }) | null;
  setOpenNote(note: State['openNote']): void;
  /** A PDF being added needs its password. */
  passwordAsk: { fileName: string; wrong: boolean; answer(password: string | null): void } | null;
  /** The magnifying glass is on the page. */
  loupe: boolean;
  setLoupe(on: boolean): void;
  toast: { text: string; at: number; action?: ToastAction } | null;
  /** Progress of an import of several files. */
  importing: { done: number; total: number } | null;
  /** When the library was last saved to a backup file on this device. */
  lastBackupAt: number | null;
  /** The backup reminder stays quiet until this time. */
  backupSnoozedUntil: number;
  /** The one-time picture of the tap zones has been dismissed. */
  gestureHintSeen: boolean;
  shapeKind: ShapeKind;
  eraserMode: EraserMode;
  /** The stylus side button is held, so the pen erases until it is let go. */
  penErasing: boolean;
  selection: Selection | null;
  /** Copied markings (and snipped page pieces), in the coordinates of the page they came from. */
  clipboard: Item[] | null;
  /** Page the clipboard came from, so pasting back onto it offsets the copy. */
  clipboardFrom: string | null;
  /** Performance lock: only page turns and jump links work. */
  locked: boolean;
  /** Turn pages by turning your head (front camera). On for this visit only. */
  faceTurns: boolean;
  customStamps: CustomStamp[];

  init(): Promise<void>;
  importFiles(files: File[]): Promise<void>;
  openScore(id: string): void;
  closeTab(id: string): void;
  setActive(id: string): void;
  stepTab(dir: 1 | -1): void;
  moveTab(from: number, to: number): void;
  setPosition(scoreId: string, position: Position): void;
  goTo(page: number): void;
  /** Turn the page. Hides the bars when that setting is on, unless `keepBars` (a turn made from the bars themselves). */
  turn(dir: 1 | -1, keepBars?: boolean): void;
  setSpread(spread: boolean): void;
  updateSettings(patch: Partial<Settings>): void;
  renameScore(id: string, name: string): void;
  updateScore(id: string, patch: Partial<Pick<Score, 'name' | 'composer' | 'tags' | 'crop' | 'pageCrops' | 'scrollSpeed' | 'markScale' | 'tempo' | 'beats' | 'subdivision'>>): void;
  /** Carry on into the neighbouring tab (at the end or start of a score). */
  continueTab(dir: 1 | -1): void;
  /** The setlist being played, in its own order, so a piece listed twice comes round again. */
  run: { order: string[]; at: number } | null;
  /** Drop everything cached for a score whose pages were just edited. */
  pagesEdited(scoreId: string): Promise<void>;

  setActiveLayer(scoreId: string, id: string): void;
  setLayerVisible(scoreId: string, id: string, visible: boolean): void;
  addLayer(scoreId: string, name: string): string;
  renameLayer(scoreId: string, id: string, name: string): void;
  /** Delete a layer and every marking on it. */
  removeLayer(scoreId: string, id: string): Promise<void>;
  saveCustomStamp(name: string, items: Item[]): void;
  deleteCustomStamp(id: string): void;
  /** Delete a score. It can be brought back from the toast for a few seconds. */
  removeScore(id: string): Promise<void>;
  markBackedUp(): void;
  snoozeBackup(): void;
  dismissGestureHint(): void;
  /** Re-read scores and setlists from storage (after a restore). */
  reloadLibrary(): Promise<void>;
  /** Take on a saved pen setup (from this device, or a backup restored onto a new one). */
  applyPen(pen: Partial<Record<string, unknown>>): void;

  loadItems(scoreId: string, page: number): Promise<void>;
  /** Save a page's markings. `from` is what `items` was made from, when that may not be what is on the page by now. */
  commitItems(scoreId: string, page: number, items: Item[], from?: Item[]): void;
  undo(): void;
  redo(): void;
  setSelection(selection: Selection | null): void;
  copySelection(): void;
  deleteSelection(): void;
  duplicateSelection(): void;
  setClipboard(items: Item[], from: string): void;
  /** Paste the clipboard onto the current page and select it. */
  paste(): void;

  addBookmark(title: string): void;
  removeBookmark(id: string): void;
  renameBookmark(id: string, title: string): void;
  startLink(point: PagePoint): void;
  setLinkLabel(label: string): void;
  completeLink(target: PagePoint): void;
  cancelLink(): void;
  removeLink(scoreId: string, id: string): void;
  /** Mark where a bar or letter is, or rename (with the same id) or remove (with no label) one that is marked. */
  putPlace(scoreId: string, place: Place): void;
  /** Go to a bar, a letter or a page by name. Tells whether there was anywhere to go. */
  goToPlace(query: string): Promise<boolean>;
  /** Cut a whole page, so turning skips it, or play it again. `quiet`: from a button that shows it and undoes it itself. */
  setPageCut(scoreId: string, page: number, cut: boolean, quiet?: boolean): void;
  /** Flag a spot to practise later. */
  addFlag(scoreId: string, spot: PagePoint): void;
  updateFlag(scoreId: string, id: string, patch: Partial<Pick<Flag, 'text' | 'done'>>): void;
  removeFlags(scoreId: string, ids: string[]): void;
  /** Open the score a flag is in, at the flag. */
  openFlag(scoreId: string, id: string): void;
  followLink(scoreId: string, link: JumpLink): void;

  createSetlist(name: string): void;
  createFolder(name: string): void;
  /** Rename a folder on every score in it. Renaming onto another folder's name puts the two together. */
  renameFolder(from: string, to: string): void;
  /** Delete a folder. Its scores stay in the library. */
  deleteFolder(name: string): void;
  setToolsBusy(busy: boolean): void;
  setToolsBeat(beat: { n: number; beat: number; beats: number; countIn: boolean } | null): void;
  renameSetlist(id: string, name: string): void;
  removeSetlist(id: string): void;
  addToSetlist(id: string, scoreId: string): void;
  removeFromSetlist(id: string, index: number): void;
  moveInSetlist(id: string, from: number, to: number): void;
  openSetlist(id: string): void;

  setAnnotating(on: boolean): void;
  setTool(tool: Tool): void;
  setColor(color: string): void;
  /** Choose a colour from the full set: it also takes the place on the palette of the colour in use. */
  assignColor(color: string): void;
  setSize(size: number): void;
  setStampKind(kind: string): void;
  setShapeKind(kind: ShapeKind): void;
  setEraserMode(mode: EraserMode): void;
  setLocked(locked: boolean): void;
  setFaceTurns(on: boolean): void;
  setPanel(panel: Panel): void;
  setToolsOpen(open: boolean): void;
  setBarsVisible(visible: boolean): void;
  showToast(text: string, action?: ToastAction): void;
  /** Explain why a finger left no mark (shown a few times at most, and never once a stylus is in use). */
  hintStylusOnly(): void;
}

/** What is remembered of the pen between visits. */
const PEN_KEYS = ['tool', 'lastExtra', 'inkColor', 'highlightColor', 'sizes', 'opacities', 'stampKind', 'shapeKind', 'eraserMode', 'customColors', 'recentStamps', 'inkSlots', 'highlightSlots'] as const;
/** How many colours of your own are kept beside the built-in ones. */
export const MAX_CUSTOM_COLORS = 3;
/** How many colours the palette keeps within reach. */
const QUICK_SLOTS = 3;
type PenSetup = Pick<State, (typeof PEN_KEYS)[number]>;

export const useStore = create<State>((set, get) => {
  const saveScore = (id: string, patch: Partial<Score>, quiet = false) => {
    const score = get().scores[id];
    if (!score) return;
    const next = { ...score, ...patch };
    set((s) => ({ scores: { ...s.scores, [id]: next } }));
    keeper.saveScore(score, next, quiet);
  };

  /** Stores what is changed below, and shows what other windows change. */
  const keeper = createKeeper({
    get,
    set: (patch: (shown: Shown) => Partial<Shown>) => set(patch),
    isLeaving: (id) => pendingDeletes.has(id),
    scoreGone(id) {
      // It cannot be brought back here either: its file is no longer stored.
      pendingDeletes.get(id)?.cancel();
      const score = get().scores[id];
      if (!score) return;
      const wasOpen = get().tabs.includes(id);
      get().closeTab(id);
      set((s) => ({ ...withoutPages(s, id), scores: without(s.scores, id), setlists: s.setlists.map((x) => (x.scoreIds.includes(id) ? { ...x, scoreIds: x.scoreIds.filter((y) => y !== id) } : x)) }));
      if (wasOpen) get().showToast(`“${score.name}” was deleted in another window.`);
    },
    scoreChanging(before, after) {
      const layers = new Set(layersOf(after).map((l) => l.id));
      const { id } = before;
      if ((after.rev ?? 0) !== (before.rev ?? 0)) {
        // Its pages were edited, or replaced from a backup.
        forgetDoc(id);
        set((s) => ({ ...withoutPages(s, id), positions: { ...s.positions, [id]: { page: Math.min(s.positions[id]?.page ?? 1, after.pageCount), half: false } } }));
      } else if (layersOf(before).some((l) => !layers.has(l.id))) {
        // Undo would bring back markings on a layer that no longer exists.
        set((s) => ({ history: without(s.history, id) }));
      }
    },
    warn(text) {
      get().showToast(text, get().locked ? undefined : { label: 'Library', run: () => get().setPanel('library') });
    },
    say: (text) => get().showToast(text),
  });

  /** Keep the folder list: the names given, without repeats, in the order they were made. */
  const saveFolders = (names: string[]) => {
    const next = [...new Set(names)];
    const now = get().folders;
    if (next.length === now.length && next.every((f, i) => f === now[i])) return;
    set({ folders: next });
    keeper.saveShared('folders', now, next);
  };
  /** Every tag on a score is a folder, so ones that arrive with a backup or an older library join the list. */
  const syncFolders = () => saveFolders([...get().folders, ...Object.values(get().scores).flatMap((s) => s.tags ?? [])]);

  const saveSetlist = (id: string, change: (setlist: Setlist) => Setlist) => {
    const current = get().setlists.find((s) => s.id === id);
    if (!current) return;
    const next = change(current);
    set((s) => ({ setlists: s.setlists.map((x) => (x.id === id ? next : x)) }));
    keeper.saveSetlist(id, current, next);
  };

  /**
   * Choosing a colour while markings are selected gives them that colour, in one step that undo takes back.
   * Highlighting keeps its own colours (an ink colour would hide the notes); a copied picture, a note or a cut has none to change.
   */
  const recolourSelection = (color: string) => {
    const sel = get().selection;
    if (!sel) return;
    const items = get().items[pageKey(sel.scoreId, sel.page)] ?? [];
    const dyed = items.map((i) => (!sel.ids.includes(i.id) || i.type === 'image' || i.type === 'note' || i.type === 'cut' || i.type === 'carry' || (i.type === 'stroke' && i.tool === 'highlighter') || i.color === color ? i : { ...i, color }));
    if (dyed.some((item, n) => item !== items[n])) get().commitItems(sel.scoreId, sel.page, dyed);
  };

  /** Ask for the password of a PDF being added. Null when the person gives up. */
  const askPassword = (fileName: string, wrong: boolean) =>
    new Promise<string | null>((resolve) => {
      const answer = (password: string | null) => {
        set({ passwordAsk: null });
        resolve(password);
      };
      set({ passwordAsk: { fileName, wrong, answer } });
    });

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
    ready: false,
    scores: {},
    setlists: [],
    run: null,
    tabs: [],
    activeId: null,
    positions: {},
    spread: false,
    settings: DEFAULT_SETTINGS,
    items: {},
    history: {},
    annotating: false,
    quickInk: false,
    startQuickInk() {
      // The bars stay as they are, so the page does not move under the stylus.
      set({ annotating: true, quickInk: isQuickTool(get().tool), selection: null });
    },
    endQuickInk() {
      if (get().annotating && get().quickInk) set({ annotating: false, quickInk: false, selection: null });
    },
    tool: 'pen',
    lastExtra: 'stamp',
    recentStamps: STARTER_STAMPS,
    inkColor: INK_COLORS[0],
    highlightColor: HIGHLIGHT_COLORS[0],
    customColors: [],
    inkSlots: INK_COLORS.slice(0, QUICK_SLOTS),
    highlightSlots: HIGHLIGHT_COLORS.slice(0, QUICK_SLOTS),
    addCustomColor(color) {
      const c = color.toLowerCase();
      if (![...INK_COLORS, ...HIGHLIGHT_COLORS].includes(c)) set({ customColors: [c, ...get().customColors.filter((x) => x !== c)].slice(0, MAX_CUSTOM_COLORS) });
      get().assignColor(c);
    },
    sizes: { pen: MEDIUM, highlighter: MEDIUM, eraser: MEDIUM, shape: MEDIUM, text: MEDIUM, stamp: MEDIUM },
    opacities: { pen: 1, highlighter: 1, shape: 1 },
    stampKind: STARTER_STAMPS[0],
    panel: null,
    toolsOpen: false,
    toolsBusy: false,
    toolsBeat: null,
    folders: [],
    barsVisible: true,
    pendingLink: null,
    flash: null,
    openNote: null,
    setOpenNote(openNote) {
      // What is written is put on the page when the card closes, so there has to be a page to put it on.
      if (openNote?.kind === 'note') keeper.startPage(openNote.scoreId, openNote.page);
      set({ openNote });
    },
    passwordAsk: null,
    loupe: false,
    setLoupe(loupe) {
      set({ loupe });
    },
    toast: null,
    importing: null,
    lastBackupAt: null,
    backupSnoozedUntil: 0,
    gestureHintSeen: false,
    shapeKind: 'line',
    eraserMode: 'whole',
    penErasing: false,
    selection: null,
    clipboard: null,
    clipboardFrom: null,
    locked: false,
    faceTurns: false,
    customStamps: [],

    async init() {
      const [scoreList, setlists, session, settings, customStamps, lastBackupAt, backupSnoozedUntil, gestureHintSeen] = await Promise.all([
        db.getScores(),
        db.getSetlists(),
        recallSession(),
        db.getValue<Partial<Settings>>('settings'),
        db.getValue<CustomStamp[]>('customStamps'),
        db.getValue<number>('lastBackupAt'),
        db.getValue<number>('backupSnoozedUntil'),
        db.getValue<boolean>('gestureHintSeen'),
      ]);
      const [pen, folders] = await Promise.all([db.getValue<Partial<PenSetup>>('pen'), db.getValue<string[]>('folders')]);
      const scores = Object.fromEntries(scoreList.map((s) => [s.id, s]));
      const tabs = (session?.tabs ?? []).filter((id) => scores[id]);
      const activeId = session?.activeId && tabs.includes(session.activeId) ? session.activeId : (tabs[0] ?? null);
      // Start opening the score on the stand now, while the screen is being put together, rather than after.
      if (activeId) void loadDoc(activeId).catch(() => {});
      const positions = Object.fromEntries(scoreList.map((s) => [s.id, { page: Math.min(session?.pages?.[s.id] ?? (s.lastPage || 1), s.pageCount), half: false }]));
      set({ ready: true, scores, setlists, tabs, activeId, positions, settings: { ...DEFAULT_SETTINGS, ...settings }, customStamps: customStamps ?? [] });
      set({ lastBackupAt: lastBackupAt ?? null, backupSnoozedUntil: backupSnoozedUntil ?? 0, gestureHintSeen: !!gestureHintSeen });
      // The pen as it was left: tool, colours and each tool's size.
      if (pen) get().applyPen(pen);
      set({ folders: folders ?? [] });
      syncFolders();
      keeper.start();
    },

    async importFiles(files) {
      const added: string[] = [];
      if (files.length > 1) set({ importing: { done: 0, total: files.length } });
      for (const [index, file] of files.entries()) {
        try {
          // A protected file is kept as an unlocked copy, so it opens, exports and can be edited like any other.
          const { pages: pageCount, title, author, buffer } = await inspectPdf(await file.arrayBuffer(), (wrong) => askPassword(file.name, wrong));
          const fromName = titleFromFile(file.name);
          const score: Score = {
            id: uid(),
            // The file name is the title, unless it says nothing and the PDF carries a real one.
            name: EMPTY_NAME.test(fromName) && written(title) ? title : fromName,
            ...(written(author) ? { composer: author } : {}),
            pageCount,
            addedAt: Date.now(),
            bytes: buffer.byteLength,
            lastPage: 1,
            bookmarks: [],
            links: [],
          };
          await db.putFile(score.id, buffer);
          await db.putScore(score);
          keeper.tell(`score:${score.id}`);
          set((s) => ({
            scores: { ...s.scores, [score.id]: score },
            positions: { ...s.positions, [score.id]: { page: 1, half: false } },
          }));
          added.push(score.id);
        } catch (error) {
          if (error instanceof PasswordDeclined) {
            get().showToast(`“${file.name}” was not added: it needs its password.`);
            continue;
          }
          const full = error instanceof DOMException && error.name === 'QuotaExceededError';
          get().showToast(full ? `No storage left for “${file.name}”. Delete some scores and try again.` : `“${file.name}” could not be read as a PDF.`);
        }
        if (files.length > 1) set({ importing: { done: index + 1, total: files.length } });
      }
      set({ importing: null });
      if (added.length) {
        set((s) => ({ tabs: [...s.tabs, ...added], activeId: added[0], panel: null }));
        // Ask the browser not to evict stored scores under storage pressure.
        navigator.storage?.persist?.().catch(() => {});
      }
    },

    openScore(id) {
      if (!get().scores[id]) return;
      set((s) => ({ tabs: s.tabs.includes(id) ? s.tabs : [...s.tabs, id], activeId: id, panel: null, selection: null }));
      saveScore(id, { openedAt: Date.now() }, true);
    },

    closeTab(id) {
      const { tabs, activeId } = get();
      const index = tabs.indexOf(id);
      if (index < 0) return;
      const next = tabs.filter((t) => t !== id);
      releaseDoc(id);
      set({
        tabs: next,
        activeId: activeId === id ? (next[index] ?? next[index - 1] ?? null) : activeId,
        annotating: next.length ? get().annotating : false,
        pendingLink: null,
      });
    },

    setActive(id) {
      if (!get().tabs.includes(id)) return;
      set({ activeId: id, selection: null, pendingLink: get().pendingLink?.scoreId === id ? get().pendingLink : null });
      if (Date.now() - (get().scores[id]?.openedAt ?? 0) > 60_000) saveScore(id, { openedAt: Date.now() }, true);
    },

    moveTab(from, to) {
      set((s) => ({ tabs: moved(s.tabs, from, to) }));
    },

    stepTab(dir) {
      const { tabs, activeId } = get();
      if (!activeId || tabs.length < 2) return;
      const next = tabs[(tabs.indexOf(activeId) + dir + tabs.length) % tabs.length];
      get().setActive(next);
    },

    setPosition(scoreId, position) {
      const score = get().scores[scoreId];
      if (!score) return;
      const page = Math.max(1, Math.min(score.pageCount, Math.round(position.page)));
      const half = position.half && page < score.pageCount;
      set((s) => ({ positions: { ...s.positions, [scoreId]: { page, half } } }));
      if (get().selection?.scoreId === scoreId && get().selection?.page !== page && !(get().spread && Math.abs((get().selection?.page ?? 0) - page) <= 1)) set({ selection: null });
      if (score.lastPage !== page) saveScore(scoreId, { lastPage: page }, true);
    },

    goTo(page) {
      const { activeId } = get();
      if (activeId) get().setPosition(activeId, { page, half: false });
    },

    turn(dir, keepBars) {
      const { activeId, scores, positions, spread, settings } = get();
      if (!activeId) return;
      // A mark made in passing is finished once the music moves on.
      if (!get().pendingLink) get().endQuickInk();
      if (!keepBars && settings.autoHideBars && get().barsVisible && !get().annotating && !get().pendingLink) set({ barsVisible: false });
      if (settings.layout === 'scroll') return scrollBus.emit(dir);
      const to = turned(positions[activeId] ?? { page: 1, half: false }, dir, scores[activeId].pageCount, spread, settings.halfTurns, scores[activeId].cutPages, carriedFrom(activeId));
      if (to) return get().setPosition(activeId, to);

      // At the first or last page: carry on into the neighbouring tab.
      get().continueTab(dir);
    },

    continueTab(dir) {
      const { activeId, scores, settings, tabs, run } = get();
      if (!activeId || !settings.continueTabs) return;
      // In a setlist, follow its order (repeats included) rather than the tabs.
      if (run) {
        let at = run.order[run.at] === activeId ? run.at : run.order.indexOf(activeId);
        if (at >= 0) {
          let next = at + dir;
          while (run.order[next] && !tabs.includes(run.order[next])) next += dir;
          const nextId = run.order[next];
          if (!nextId) return;
          at = next;
          set({ run: { ...run, at } });
          get().setPosition(nextId, { page: firstPlayed(scores[nextId], dir), half: false });
          get().setActive(nextId);
          const again = run.order.slice(0, at).includes(nextId);
          get().showToast(again ? `${scores[nextId].name} (again)` : scores[nextId].name);
          return;
        }
      }
      const nextId = tabs[tabs.indexOf(activeId) + dir];
      if (!nextId) return;
      get().setPosition(nextId, { page: firstPlayed(scores[nextId], dir), half: false });
      get().setActive(nextId);
      get().showToast(scores[nextId].name);
    },

    async pagesEdited(scoreId) {
      // The score's new revision shows its old pages, markings and undo steps are out of date.
      await get().reloadLibrary();
      set((s) => ({ history: without(s.history, scoreId), selection: null }));
    },

    setActiveLayer(scoreId, id) {
      const score = get().scores[scoreId];
      if (!score) return;
      saveScore(scoreId, { activeLayer: id, layers: layersOf(score).map((l) => (l.id === id ? { ...l, visible: true } : l)) });
    },

    setLayerVisible(scoreId, id, visible) {
      const score = get().scores[scoreId];
      if (!score) return;
      saveScore(scoreId, { layers: layersOf(score).map((l) => (l.id === id ? { ...l, visible } : l)) });
      set({ selection: null });
    },

    addLayer(scoreId, name) {
      const score = get().scores[scoreId];
      const layer: Layer = { id: uid(), name: name.trim() || 'New layer', visible: true };
      if (score) saveScore(scoreId, { layers: [...layersOf(score), layer] });
      return layer.id;
    },

    renameLayer(scoreId, id, name) {
      const score = get().scores[scoreId];
      if (score && name.trim()) saveScore(scoreId, { layers: layersOf(score).map((l) => (l.id === id ? { ...l, name: name.trim() } : l)) });
    },

    async removeLayer(scoreId, id) {
      if (!get().scores[scoreId] || id === DEFAULT_LAYER) return;
      const strip = (page: number, items: Item[]) => {
        const kept = items.filter((i) => layerOf(i) !== id);
        if (kept.length < items.length) keeper.savePage(scoreId, page, items, kept);
        return kept.length < items.length ? kept : items;
      };
      // The pages not read yet, then those on screen, with what has not been stored yet.
      const records = await db.getAllItems(scoreId);
      const score = get().scores[scoreId];
      if (!score) return;
      for (const r of records) if (!keeper.isLoaded(scoreId, r.page)) strip(r.page, r.items);
      const items = Object.fromEntries(Object.entries(get().items).map(([k, v]) => [k, k.startsWith(`${scoreId}:`) ? strip(Number(k.slice(scoreId.length + 1)), v) : v]));
      saveScore(scoreId, {
        layers: layersOf(score).filter((l) => l.id !== id),
        activeLayer: score.activeLayer === id ? DEFAULT_LAYER : score.activeLayer,
      });
      set((s) => ({ items, history: without(s.history, scoreId), selection: null }));
    },

    saveCustomStamp(name, items) {
      const stamp: CustomStamp = { id: uid(), name: name.trim() || 'My stamp', items };
      const before = get().customStamps;
      const customStamps = [...before, stamp];
      set({ customStamps, stampKind: `custom:${stamp.id}`, recentStamps: withRecentStamp(get().recentStamps, `custom:${stamp.id}`) });
      keeper.saveShared('customStamps', before, customStamps);
      get().showToast(`Saved “${stamp.name}” to your stamps.`);
    },

    deleteCustomStamp(id) {
      const before = get().customStamps;
      const customStamps = before.filter((s) => s.id !== id);
      set({ customStamps, stampKind: get().stampKind === `custom:${id}` ? 'downbow' : get().stampKind, recentStamps: get().recentStamps.filter((kind) => kind !== `custom:${id}`) });
      keeper.saveShared('customStamps', before, customStamps);
    },

    setSpread(spread) {
      if (get().spread !== spread) set({ spread });
    },

    updateSettings(patch) {
      const before = get().settings;
      const settings = { ...before, ...patch };
      set({ settings });
      keeper.saveOwn('settings', before, settings);
      if (patch.halfTurns === false) {
        set((s) => ({
          positions: Object.fromEntries(Object.entries(s.positions).map(([id, p]) => [id, { ...p, half: false }])),
        }));
      }
    },

    renameScore(id, name) {
      if (name.trim()) saveScore(id, { name: name.trim() });
    },

    updateScore(id, patch) {
      const clean = { ...patch };
      if (clean.name !== undefined) {
        clean.name = clean.name.trim();
        if (!clean.name) delete clean.name;
      }
      if (clean.composer !== undefined) clean.composer = clean.composer.trim();
      if (clean.tags) clean.tags = [...new Set(clean.tags.map((t) => t.trim()).filter(Boolean))];
      if (clean.tags) saveFolders([...get().folders, ...clean.tags]);
      saveScore(id, clean);
    },

    applyPen(pen) {
      const { sizes, opacities, customColors, recentStamps, inkSlots, highlightSlots, ...rest } = pen as Partial<PenSetup>;
      const known = Object.fromEntries(Object.entries(rest).filter(([key, value]) => (PEN_KEYS as readonly string[]).includes(key) && typeof value === 'string'));
      set({ ...known, sizes: { ...get().sizes, ...sizes }, ...(Array.isArray(customColors) ? { customColors: customColors.filter((c) => typeof c === 'string').slice(0, MAX_CUSTOM_COLORS) } : {}) } as Partial<State>);
      const faded = Object.entries(opacities ?? {}).filter(([key, value]) => isFading(key as Tool) && typeof value === 'number' && value >= MIN_OPACITY && value <= 1);
      set({ opacities: { ...get().opacities, ...Object.fromEntries(faded) } });
      const slots = (value: unknown) => Array.isArray(value) && value.length === QUICK_SLOTS && value.every((c) => typeof c === 'string');
      if (slots(inkSlots)) set({ inkSlots });
      if (slots(highlightSlots)) set({ highlightSlots });
      if (get().stampKind.startsWith('custom:') && !get().customStamps.some((c) => `custom:${c.id}` === get().stampKind)) set({ stampKind: 'downbow' });
      if (isQuickTool(get().lastExtra)) set({ lastExtra: 'stamp' });
      if (Array.isArray(recentStamps)) {
        const exists = (kind: unknown): kind is string => typeof kind === 'string' && (kind.startsWith('custom:') ? get().customStamps.some((c) => `custom:${c.id}` === kind) : kind in STAMP_BY_KIND);
        set({ recentStamps: recentStamps.filter(exists).slice(0, MAX_RECENT_STAMPS) });
      }
    },

    async reloadLibrary() {
      await keeper.refreshAll();
      syncFolders();
      keeper.tell();
    },

    async removeScore(id) {
      const score = get().scores[id];
      if (!score) return;
      const tabIndex = get().tabs.indexOf(id);
      const wasActive = get().activeId === id;
      const before = get()
        .setlists.filter((s) => s.scoreIds.includes(id))
        .map((s) => ({ id: s.id, scoreIds: s.scoreIds }));
      const rest = (ids: string[]) => ids.filter((x) => x !== id);

      // Gone from the screen at once; storage is only touched when the undo time is up.
      get().closeTab(id);
      set((s) => {
        const scores = { ...s.scores };
        delete scores[id];
        return { scores, setlists: s.setlists.map((x) => (x.scoreIds.includes(id) ? { ...x, scoreIds: rest(x.scoreIds) } : x)) };
      });

      const commit = () => {
        cancel();
        forgetCover(id);
        for (const b of before) {
          const current = get().setlists.find((x) => x.id === b.id);
          // Storage still has the score in its setlists, as other windows do.
          if (current) keeper.saveSetlist(b.id, { ...current, scoreIds: [...current.scoreIds, ...b.scoreIds.filter((x) => x === id)] }, current);
        }
        keeper.deleteScore(id);
      };
      const timer = window.setTimeout(commit, UNDO_MS);
      const cancel = () => {
        window.clearTimeout(timer);
        pendingDeletes.delete(id);
      };
      pendingDeletes.set(id, { commit, cancel });

      get().showToast(`Deleted “${score.name}”.`, {
        label: 'Undo',
        run: () => {
          if (!pendingDeletes.has(id)) return;
          cancel();
          set((s) => ({
            scores: { ...s.scores, [id]: score },
            setlists: s.setlists.map((x) => {
              const b = before.find((y) => y.id === x.id);
              if (!b) return x;
              // Back in its old places, unless the setlist was rearranged in the meantime.
              const untouched = x.scoreIds.join() === rest(b.scoreIds).join();
              return { ...x, scoreIds: untouched ? b.scoreIds : [...x.scoreIds, id] };
            }),
            tabs: tabIndex >= 0 && !s.tabs.includes(id) ? [...s.tabs.slice(0, tabIndex), id, ...s.tabs.slice(tabIndex)] : s.tabs,
            activeId: tabIndex >= 0 && (wasActive || !s.activeId) ? id : s.activeId,
          }));
          // Nothing was stored, but another window may have changed them meanwhile.
          keeper.refresh(`score:${id}`);
          for (const b of before) keeper.refresh(`setlist:${b.id}`);
        },
      });
    },

    markBackedUp() {
      const lastBackupAt = Date.now();
      set({ lastBackupAt });
      keeper.saveOwn('lastBackupAt', null, lastBackupAt);
    },

    snoozeBackup() {
      const backupSnoozedUntil = Date.now() + 14 * 24 * 60 * 60 * 1000;
      set({ backupSnoozedUntil });
      keeper.saveOwn('backupSnoozedUntil', null, backupSnoozedUntil);
    },

    dismissGestureHint() {
      if (get().gestureHintSeen) return;
      set({ gestureHintSeen: true });
      keeper.saveOwn('gestureHintSeen', null, true);
    },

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

    undo: () => takeStep(true),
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

    addBookmark(title) {
      const { activeId, scores, positions } = get();
      if (!activeId) return;
      const page = positions[activeId]?.page ?? 1;
      const bookmark: Bookmark = { id: uid(), page, title: title.trim() || `Page ${page}` };
      const bookmarks = [...scores[activeId].bookmarks, bookmark].sort((a, b) => a.page - b.page);
      saveScore(activeId, { bookmarks });
    },

    renameBookmark(id, title) {
      const { activeId, scores } = get();
      if (activeId && title.trim()) saveScore(activeId, { bookmarks: scores[activeId].bookmarks.map((b) => (b.id === id ? { ...b, title: title.trim() } : b)) });
    },

    removeBookmark(id) {
      const { activeId, scores } = get();
      if (activeId) saveScore(activeId, { bookmarks: scores[activeId].bookmarks.filter((b) => b.id !== id) });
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

    putPlace(scoreId, place) {
      const score = get().scores[scoreId];
      if (!score) return;
      const others = (score.places ?? []).filter((p) => p.id !== place.id);
      const label = place.label.trim();
      saveScore(scoreId, { places: label ? [...others, { ...place, label: /^([a-z])\1?$/i.test(label) ? label.toUpperCase() : label }] : others });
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
      else get().setPosition(score.id, { page: found.page, half: false });
      if (found.hint) get().showToast(found.hint);
      return true;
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
      if (get().activeId !== scoreId) get().openScore(scoreId);
      if (get().settings.autoHideBars) set({ barsVisible: false });
      set({ panel: null });
      get().showSpot(scoreId, { page: flag.page, x: flag.x, y: flag.y });
    },

    followLink(scoreId, link) {
      get().showSpot(scoreId, link.to);
    },
    showSpot(scoreId, spot) {
      get().setPosition(scoreId, { page: spot.page, half: false });
      // Bars that lie over the page would cover words found near its top or bottom.
      if (spot.box && get().settings.autoHideBars) set({ barsVisible: false });
      const at = Date.now();
      set({ flash: { ...spot, scoreId, at } });
      // Words take longer to find on the page than a landing place.
      setTimeout(() => {
        if (get().flash?.at === at) set({ flash: null });
      }, spot.box ? 4000 : 2000);
    },

    createFolder(name) {
      if (name.trim()) saveFolders([...get().folders, name.trim()]);
    },
    renameFolder(from, to) {
      const next = to.trim();
      if (!next || next === from) return;
      saveFolders(get().folders.map((f) => (f === from ? next : f)));
      for (const score of Object.values(get().scores)) {
        if (score.tags?.includes(from)) get().updateScore(score.id, { tags: score.tags.map((t) => (t === from ? next : t)) });
      }
    },
    deleteFolder(name) {
      for (const score of Object.values(get().scores)) {
        if (score.tags?.includes(name)) get().updateScore(score.id, { tags: score.tags.filter((t) => t !== name) });
      }
      saveFolders(get().folders.filter((f) => f !== name));
    },
    setToolsBusy(toolsBusy) {
      if (get().toolsBusy !== toolsBusy) set({ toolsBusy });
    },
    setToolsBeat(toolsBeat) {
      set({ toolsBeat });
    },
    createSetlist(name) {
      const setlist: Setlist = { id: uid(), name: name.trim() || 'Untitled setlist', scoreIds: [] };
      set((s) => ({ setlists: [...s.setlists, setlist] }));
      keeper.saveSetlist(setlist.id, null, setlist);
    },

    renameSetlist(id, name) {
      if (name.trim()) saveSetlist(id, (s) => ({ ...s, name: name.trim() }));
    },

    removeSetlist(id) {
      const setlist = get().setlists.find((x) => x.id === id);
      if (!setlist) return;
      set((s) => ({ setlists: s.setlists.filter((x) => x.id !== id) }));
      keeper.saveSetlist(id, setlist, null);
    },

    addToSetlist(id, scoreId) {
      saveSetlist(id, (s) => ({ ...s, scoreIds: [...s.scoreIds, scoreId] }));
    },

    removeFromSetlist(id, index) {
      saveSetlist(id, (s) => ({ ...s, scoreIds: s.scoreIds.filter((_, i) => i !== index) }));
    },

    moveInSetlist(id, from, to) {
      saveSetlist(id, (s) => ({ ...s, scoreIds: moved(s.scoreIds, from, to) }));
    },

    openSetlist(id) {
      const { setlists, scores, tabs } = get();
      const setlist = setlists.find((s) => s.id === id);
      if (!setlist) return;
      const order = setlist.scoreIds.filter((scoreId) => scores[scoreId]);
      const next = [...new Set(order)];
      if (!next.length) return get().showToast('This setlist has no scores yet.');
      const before = { tabs, activeId: get().activeId, positions: get().positions };
      tabs.filter((tab) => !next.includes(tab)).forEach(releaseDoc);
      set({ tabs: next, activeId: next[0], panel: null, annotating: false, pendingLink: null, run: { order, at: 0 } });
      next.forEach((scoreId) => get().setPosition(scoreId, { page: firstPlayed(scores[scoreId], 1), half: false }));
      // A setlist takes the place of the open tabs; offer them back if any were closed.
      if (before.tabs.some((tab) => !next.includes(tab))) {
        get().showToast(`“${setlist.name}” opened in place of your tabs.`, {
          label: 'Undo',
          run: () => {
            const tabsNow = before.tabs.filter((tab) => get().scores[tab]);
            set({ run: null, tabs: tabsNow, activeId: before.activeId && tabsNow.includes(before.activeId) ? before.activeId : (tabsNow[0] ?? null) });
            tabsNow.forEach((scoreId) => before.positions[scoreId] && get().setPosition(scoreId, before.positions[scoreId]));
          },
        });
      }
    },

    setAnnotating(on) {
      // Leaving keeps the bars as they are: the palette floats, so nothing else needs to move.
      // Tools for setting a score up are put away when done, so a stylus on the page writes again instead of boxing more bars.
      const tool = !on && SETUP_TOOLS.includes(get().tool) ? 'pen' : get().tool;
      set({ annotating: on, tool, quickInk: false, barsVisible: on ? true : get().barsVisible, selection: null, pendingLink: on ? get().pendingLink : null });
    },
    setTool(tool) {
      const quick = isQuickTool(tool);
      set({ tool, selection: tool === 'select' ? get().selection : null, lastExtra: quick ? get().lastExtra : tool, quickInk: get().quickInk && quick });
    },
    setShapeKind(shapeKind) {
      set({ shapeKind, tool: 'shape', lastExtra: 'shape', quickInk: false });
    },
    setEraserMode(eraserMode) {
      set({ eraserMode, tool: 'eraser' });
    },
    setLocked(locked) {
      // Said as the bars go, because the only way back is a press and hold nobody would guess.
      if (locked && !get().locked) get().showToast('Locked. Press and hold the lock in the corner to unlock.');
      set({ locked, loupe: false, openNote: null, annotating: false, selection: null, pendingLink: null, panel: null, toolsOpen: false, barsVisible: !locked });
    },
    setFaceTurns(faceTurns) {
      set({ faceTurns });
    },
    setColor(color) {
      if (get().tool === 'highlighter') set({ highlightColor: color });
      else set({ inkColor: color });
      recolourSelection(color);
    },
    assignColor(color) {
      const highlighting = get().tool === 'highlighter';
      const slots = [...(highlighting ? get().highlightSlots : get().inkSlots)];
      // The colour in use gives up its place. One that was never on the palette is in the last place, as the palette shows it.
      const used = slots.indexOf(highlighting ? get().highlightColor : get().inkColor);
      const at = used < 0 ? QUICK_SLOTS - 1 : used;
      // A colour already on the palette swaps places, so none is lost and none appears twice.
      const from = slots.indexOf(color);
      if (from >= 0) slots[from] = slots[at];
      slots[at] = color;
      set(highlighting ? { highlightSlots: slots, highlightColor: color } : { inkSlots: slots, inkColor: color });
      recolourSelection(color);
    },
    setSize(size) {
      const { tool, sizes } = get();
      if (isSized(tool)) set({ sizes: { ...sizes, [tool]: size } });
    },
    setOpacity(opacity) {
      const { tool, opacities } = get();
      if (isFading(tool)) set({ opacities: { ...opacities, [tool]: opacity } });
    },
    setStampKind(stampKind) {
      set({ stampKind, tool: 'stamp', lastExtra: 'stamp', quickInk: false, recentStamps: withRecentStamp(get().recentStamps, stampKind) });
    },
    setPanel(panel) {
      set({ panel });
    },
    setToolsOpen(toolsOpen) {
      set({ toolsOpen });
    },
    setBarsVisible(barsVisible) {
      set({ barsVisible });
    },
    showToast(text, action) {
      set({ toast: { text, at: Date.now(), action } });
    },
    hintStylusOnly() {
      if (stylusHints >= 3) return;
      stylusHints += 1;
      get().showToast('Only a stylus marks the page. To draw with a finger too, tap ⋯ on the palette and turn on Draw with a finger.');
    },
  };
});

// Remember the pen between visits.
useStore.subscribe((state, previous) => {
  if (state.ready && PEN_KEYS.some((key) => state[key] !== previous[key])) {
    // Not worth a warning when it fails: it is saved with the next change.
    db.setValue('pen', Object.fromEntries(PEN_KEYS.map((key) => [key, state[key]]))).catch(() => {});
  }
});

// Remember which tabs are open between visits, and where this window is in them.
useStore.subscribe((state, previous) => {
  if (!state.ready) return;
  const { tabs, activeId, positions } = state;
  const tabsChanged = tabs !== previous.tabs || activeId !== previous.activeId;
  if (tabsChanged || positions !== previous.positions) rememberSession({ tabs, activeId, pages: Object.fromEntries(tabs.map((id) => [id, positions[id]?.page ?? 1])) }, tabsChanged);
});

// Leaving the page ends the chance to undo a deletion, so finish any that are waiting.
window.addEventListener('pagehide', flushDeletes);
