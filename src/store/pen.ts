import { STAMP_BY_KIND } from '../stamps';
import { HIGHLIGHT_COLORS, INK_COLORS, MAX_CUSTOM_COLORS, MAX_RECENT_STAMPS, MEDIUM, MIN_OPACITY, isFading, isQuickTool, isSized, type FadingTool, type SizedTool } from '../tools';
import { pageKey } from '../turning';
import { uid, type CustomStamp, type EraserMode, type Item, type ShapeKind, type Tool } from '../types';
import { isWhiteout } from '../whiteout';
import type { Slice, State } from './state';

/** What is remembered of the pen between visits. */
export const PEN_KEYS = ['tool', 'lastExtra', 'inkColor', 'highlightColor', 'sizes', 'opacities', 'stampKind', 'shapeKind', 'eraserMode', 'customColors', 'recentStamps', 'inkSlots', 'highlightSlots'] as const;
export type PenSetup = Pick<State, (typeof PEN_KEYS)[number]>;
/** How many colours the palette keeps within reach. */
const QUICK_SLOTS = 3;
/** Tools for setting a score up, put away when annotating ends. */
const SETUP_TOOLS: Tool[] = ['cut', 'place', 'carry'];
/**
 * White-out is never in hand when marking starts, only once it is picked up: what it paints cannot be seen
 * on clean paper, so a stylus that began with it would wipe out notes before anyone noticed.
 */
const putDown = (tool: Tool): Tool => (tool === 'whiteout' ? 'pen' : tool);
/** Stamps offered before any have been chosen. */
const STARTER_STAMPS = ['accent', 'breath', 'cresc', 'dim', 'sharp', 'watch'];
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

export interface PenSlice {
  annotating: boolean;
  /**
   * Annotating was started by the stylus touching the page, not by the Annotate button.
   * Such a session ends by itself on a page turn or after a pause, unless another tool is picked up.
   */
  quickInk: boolean;
  tool: Tool;
  /** The tool last chosen from the palette's More menu. It keeps a place on the palette. */
  lastExtra: Tool;
  inkColor: string;
  highlightColor: string;
  /** Colours picked beyond the built-in ones, most recent first. Shared by ink and highlighter. */
  customColors: string[];
  /** The three colours kept on the palette, for ink and for the highlighter. Their places never change, only what is in them. */
  inkSlots: string[];
  highlightSlots: string[];
  sizes: Record<SizedTool, number>;
  /** How strongly each tool's lines show, from MIN_OPACITY to 1. */
  opacities: Record<FadingTool, number>;
  stampKind: string;
  /** Stamps chosen lately, offered first. Each keeps its place in the row until another replaces it. */
  recentStamps: string[];
  customStamps: CustomStamp[];
  shapeKind: ShapeKind;
  eraserMode: EraserMode;
  /** The stylus side button is held, so the pen erases until it is let go. */
  penErasing: boolean;

  startQuickInk(): void;
  endQuickInk(): void;
  setAnnotating(on: boolean): void;
  setTool(tool: Tool): void;
  setColor(color: string): void;
  /** Choose a colour from the full set: it also takes the place on the palette of the colour in use. */
  assignColor(color: string): void;
  addCustomColor(color: string): void;
  setSize(size: number): void;
  setOpacity(opacity: number): void;
  setStampKind(kind: string): void;
  saveCustomStamp(name: string, items: Item[]): void;
  deleteCustomStamp(id: string): void;
  setShapeKind(kind: ShapeKind): void;
  setEraserMode(mode: EraserMode): void;
  /** Take on a saved pen setup (from this device, or a backup restored onto a new one). */
  applyPen(pen: Partial<Record<string, unknown>>): void;
}

export const penSlice: Slice<PenSlice> = (set, get, { keeper }) => {
  /**
   * Choosing a colour while markings are selected gives them that colour, in one step that undo takes back.
   * Highlighting keeps its own colours (an ink colour would hide the notes); a copied picture, a note, a cut or white-out has none to change.
   */
  const recolourSelection = (color: string) => {
    const sel = get().selection;
    if (!sel) return;
    const items = get().items[pageKey(sel.scoreId, sel.page)] ?? [];
    const dyed = items.map((i) => (!sel.ids.includes(i.id) || i.type === 'image' || i.type === 'note' || i.type === 'cut' || i.type === 'carry' || (i.type === 'stroke' && i.tool === 'highlighter') || isWhiteout(i) || i.color === color ? i : { ...i, color }));
    if (dyed.some((item, n) => item !== items[n])) get().commitItems(sel.scoreId, sel.page, dyed);
  };

  return {
    annotating: false,
    quickInk: false,
    tool: 'pen',
    lastExtra: 'stamp',
    inkColor: INK_COLORS[0],
    highlightColor: HIGHLIGHT_COLORS[0],
    customColors: [],
    inkSlots: INK_COLORS.slice(0, QUICK_SLOTS),
    highlightSlots: HIGHLIGHT_COLORS.slice(0, QUICK_SLOTS),
    sizes: { pen: MEDIUM, highlighter: MEDIUM, eraser: MEDIUM, shape: MEDIUM, text: MEDIUM, stamp: MEDIUM, whiteout: MEDIUM },
    opacities: { pen: 1, highlighter: 1, shape: 1 },
    stampKind: STARTER_STAMPS[0],
    recentStamps: STARTER_STAMPS,
    customStamps: [],
    shapeKind: 'line',
    eraserMode: 'whole',
    penErasing: false,

    startQuickInk() {
      // The bars stay as they are, so the page does not move under the stylus.
      const tool = putDown(get().tool);
      set({ annotating: true, tool, quickInk: isQuickTool(tool), selection: null });
    },

    endQuickInk() {
      if (get().annotating && get().quickInk) set({ annotating: false, quickInk: false, selection: null });
    },

    setAnnotating(on) {
      // Leaving keeps the bars as they are: the palette floats, so nothing else needs to move.
      // Tools for setting a score up are put away when done, so a stylus on the page writes again instead of boxing more bars.
      const tool = !on && SETUP_TOOLS.includes(get().tool) ? 'pen' : putDown(get().tool);
      set({ annotating: on, tool, quickInk: false, barsVisible: on ? true : get().barsVisible, selection: null, pendingLink: on ? get().pendingLink : null });
    },

    setTool(tool) {
      const quick = isQuickTool(tool);
      set({ tool, selection: tool === 'select' ? get().selection : null, lastExtra: quick ? get().lastExtra : tool, quickInk: get().quickInk && quick });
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

    addCustomColor(color) {
      const c = color.toLowerCase();
      if (![...INK_COLORS, ...HIGHLIGHT_COLORS].includes(c)) set({ customColors: [c, ...get().customColors.filter((x) => x !== c)].slice(0, MAX_CUSTOM_COLORS) });
      get().assignColor(c);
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

    setShapeKind(shapeKind) {
      set({ shapeKind, tool: 'shape', lastExtra: 'shape', quickInk: false });
    },

    setEraserMode(eraserMode) {
      set({ eraserMode, tool: 'eraser' });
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
      set({ tool: putDown(get().tool) });
      if (Array.isArray(recentStamps)) {
        const exists = (kind: unknown): kind is string => typeof kind === 'string' && (kind.startsWith('custom:') ? get().customStamps.some((c) => `custom:${c.id}` === kind) : kind in STAMP_BY_KIND);
        set({ recentStamps: recentStamps.filter(exists).slice(0, MAX_RECENT_STAMPS) });
      }
    },
  };
};
