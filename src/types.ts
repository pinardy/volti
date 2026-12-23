/** All page coordinates are PDF points in the page's upright (rotated) view, origin top-left. */

export type Tool = 'pen' | 'highlighter' | 'eraser' | 'shape' | 'text' | 'stamp' | 'select' | 'snip' | 'link' | 'note' | 'cut' | 'place' | 'carry' | 'whiteout' | 'tempo';

/** A key for each annotation tool, for a tablet with a keyboard. */
export const TOOL_KEYS: Record<string, Tool> = { p: 'pen', h: 'highlighter', e: 'eraser', s: 'stamp', t: 'text', l: 'shape', v: 'select', b: 'snip', k: 'link', n: 'note', c: 'cut', m: 'place', w: 'whiteout' };
/** The key for a tool, as a tooltip shows it. */
export const toolKey = (tool: Tool) => Object.keys(TOOL_KEYS).find((key) => TOOL_KEYS[key] === tool)?.toUpperCase();

export type ShapeKind = 'line' | 'arrow' | 'rect' | 'ellipse' | 'cresc' | 'dim';
export type EraserMode = 'whole' | 'part';
/** Auto is night while the device is in dark mode, and white otherwise. */
export type PaperMode = 'white' | 'sepia' | 'night' | 'auto';
/** Colour of the bars and panels around the page. */
export type Theme = 'dark' | 'light' | 'auto';

export interface StrokeItem {
  id: string;
  type: 'stroke';
  /** White-out covers what is printed: it is drawn in the colour of the paper, whatever `color` says, under every other marking. */
  tool: 'pen' | 'highlighter' | 'whiteout';
  color: string;
  width: number;
  /** Flat list: x0, y0, x1, y1, ... */
  points: number[];
  /** Stylus pressure per point (0–1). Present only for pressure-sensitive pen strokes. */
  pressure?: number[];
  /** Drawn as straight segments (shapes) instead of a smoothed curve. */
  straight?: boolean;
  /** How strongly it shows, 0 to 1. Absent means 1. (All highlighting is see-through besides.) */
  opacity?: number;
}

export interface TextItem {
  id: string;
  type: 'text';
  x: number;
  /** Baseline of the text. */
  y: number;
  text: string;
  size: number;
  color: string;
}

export interface StampItem {
  id: string;
  type: 'stamp';
  kind: string;
  /** Centre of the stamp. */
  x: number;
  y: number;
  size: number;
  color: string;
}

/** A copied piece of a page (from the snip tool), pasted as a picture. */
export interface ImageItem {
  id: string;
  type: 'image';
  /** Top-left corner and size, in points. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** PNG data URL. */
  src: string;
}

/** A longer comment, folded into a small icon on the page until it is tapped. */
export interface NoteItem {
  id: string;
  type: 'note';
  /** Centre of the icon. */
  x: number;
  y: number;
  /** Width and height of the icon. */
  size: number;
  text: string;
}

/** A passage that is not played, greyed out. A page that is cut whole is in the score's cutPages instead. */
export interface CutItem {
  id: string;
  type: 'cut';
  /** Top-left corner and size, in points. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Bars that are also shown at the top of the next page, so the page can be turned before they are played. */
export interface CarryItem {
  id: string;
  type: 'carry';
  /** Top-left corner and size, in points. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A tempo that starts here, shown as ♩ = 96. Tapped while reading, it starts the metronome at that tempo: see tempo.ts. */
export interface TempoItem {
  id: string;
  type: 'tempo';
  /** Middle of the mark. */
  x: number;
  y: number;
  /** Beats a minute. */
  bpm: number;
  /** Beats in a bar, when this place has its own. Absent: as the metronome is set. */
  beats?: number;
  color: string;
  /**
   * Drawn at this multiple of the usual size. Absent means 1. It is not called `size`: a version that does not
   * know this kind finds a marking under the eraser by its `size`, and has to leave this one alone.
   */
  scale?: number;
}

/** A page that is cut whole, as a marking to draw over it. */
export const wholeCut = (w: number, h: number): CutItem => ({ id: 'whole', type: 'cut', x: 0, y: 0, w, h });

/** Every marking belongs to a layer; markings saved before layers existed belong to the first one. */
export type Item = (StrokeItem | TextItem | StampItem | ImageItem | NoteItem | CutItem | CarryItem | TempoItem) & { layer?: string };

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
}

export const DEFAULT_LAYER = 'mine';

export function defaultLayers(): Layer[] {
  return [
    { id: DEFAULT_LAYER, name: 'My markings', visible: true },
    { id: 'teacher', name: 'Teacher', visible: true },
    { id: 'performance', name: 'Performance', visible: true },
  ];
}

/** A drawing saved as a reusable stamp: its markings, centred on (0, 0). */
export interface CustomStamp {
  id: string;
  name: string;
  items: Item[];
}

export type Layout = 'pages' | 'scroll';

/** Margins to hide, as fractions of the page's width and height. */
export interface Crop {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Bookmark {
  id: string;
  page: number;
  title: string;
}

export interface PagePoint {
  page: number;
  x: number;
  y: number;
}

export interface JumpLink {
  id: string;
  label: string;
  from: PagePoint;
  to: PagePoint;
}

/** Where a bar or a rehearsal letter is. A label of digits only is a bar number. */
export interface Place extends PagePoint {
  id: string;
  label: string;
}

/** A spot that went wrong, to practise later. */
export interface Flag extends PagePoint {
  id: string;
  /** When it was flagged. */
  at: number;
  text?: string;
  /** When it was ticked off. */
  done?: number;
}

export interface Score {
  id: string;
  name: string;
  pageCount: number;
  addedAt: number;
  bytes: number;
  lastPage: number;
  bookmarks: Bookmark[];
  links: JumpLink[];
  /** Bars and rehearsal letters to go to. */
  places?: Place[];
  flags?: Flag[];
  /** Pages that are cut whole. Turning skips them. */
  cutPages?: number[];
  /** The pages in the order they are played, where a repeat brings some more than once. Absent: the order of the PDF. See playOrder.ts. */
  playOrder?: number[];
  composer?: string;
  tags?: string[];
  openedAt?: number;
  /** Margins hidden while reading (all pages). Absent or null: the whole page is shown. */
  crop?: Crop | null;
  /** Margins for single pages, overriding `crop`. */
  pageCrops?: Record<number, Crop>;
  /** A faint copy: its pages are shown with whiter paper and darker notes. The PDF itself stays as it is. */
  cleanUp?: boolean;
  layers?: Layer[];
  /** Layer that new markings go on. */
  activeLayer?: string;
  /** Auto-scroll speed in pages a minute. */
  scrollSpeed?: number;
  /** The metronome's tempo and beats in a bar for this score, once it has been set. */
  tempo?: number;
  beats?: number;
  /** How many clicks the metronome gives each beat in this score: 2 for eighths, 3 for triplets, 4 for sixteenths. */
  subdivision?: number;
  /**
   * Stamps and text on this score are drawn at this multiple of their saved size, so they
   * can be matched to how big the printed music is. Absent means 1.
   */
  markScale?: number;
  /** Bumped when the pages are edited, so cached pictures of the old pages are dropped. */
  rev?: number;
}

export interface Setlist {
  id: string;
  name: string;
  scoreIds: string[];
}

export interface Settings {
  /** Show two pages side by side when the tablet is in landscape. */
  twoPages: boolean;
  /** Turn half a page at a time (portrait / single-page view). */
  halfTurns: boolean;
  /** Turning past the last page moves on to the next tab. */
  continueTabs: boolean;
  /**
   * Only a stylus (or a mouse) can add, move or erase markings. Fingers and a
   * resting palm still zoom and turn pages, but never touch the ink.
   */
  stylusOnly: boolean;
  /** Page colour: plain white, warm sepia, inverted for dark rooms, or white and inverted by turns with the device's dark mode. */
  paper: PaperMode;
  /** Dark or light bars, or whichever the device is set to. */
  theme: Theme;
  /** Turn page by page, or scroll through one long column. */
  layout: Layout;
  /** Turning a page hides the bars, so the music has the whole screen while playing. */
  autoHideBars: boolean;
  /** A stylus touching the page starts marking it, without first switching to annotating. */
  penStarts: boolean;
  /** Which edge of the page the annotation palette sits on. */
  paletteDock: PaletteDock;
  /** The order the library lists scores in. */
  librarySort: LibrarySort;
  /** The library shows scores as covers, or as a list with every name in full. */
  libraryView: LibraryView;
  /** The A the tuner and the drone are tuned to, in Hz. */
  tuningA: number;
  /** The metronome counts one bar in before its pattern starts. */
  countIn: boolean;
  /** The metronome shows the beat without sounding it, for use in a rehearsal. */
  silentBeat: boolean;
}

export type LibrarySort = 'name' | 'composer' | 'opened' | 'added';

export type LibraryView = 'covers' | 'list';

export type PaletteDock = 'bottom' | 'left' | 'right';

export interface Position {
  page: number;
  /** Half-turn state: the top half already shows the next page. */
  half: boolean;
  /** Where the reader is in the score's play order, which can have the same page more than once. Only for a score that has one. */
  step?: number;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export const layersOf = (score: { layers?: Layer[] }) => (score.layers?.length ? score.layers : defaultLayers());
export const layerOf = (item: Item) => item.layer ?? DEFAULT_LAYER;

export const MARK_SCALE_MIN = 0.4;
export const MARK_SCALE_MAX = 2.5;

/** Stamps, text, note icons and tempo marks drawn k times their saved size, around their own anchor. Pen strokes are left as drawn. */
export function scaleMarks(items: Item[], k: number): Item[] {
  if (k === 1) return items;
  return items.map((i) => (i.type === 'tempo' ? scaleTempo(i, k) : i.type === 'stamp' || i.type === 'text' || i.type === 'note' ? { ...i, size: Math.round(i.size * k * 1000) / 1000 } : i));
}

/** A tempo mark k times as large. One of the usual size says nothing about its size, so that it comes back from the screen as it was saved. */
export function scaleTempo<T extends TempoItem>(item: T, k: number): T {
  const { scale = 1, ...rest } = item;
  const next = Math.round(scale * k * 1000) / 1000;
  return (next === 1 ? rest : { ...rest, scale: next }) as T;
}
