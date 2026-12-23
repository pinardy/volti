import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { Box, Recognised } from '../../geometry';
import type { Flag, Item, JumpLink, Place, Tool } from '../../types';

/** The tools that draw a line where the pointer goes. */
export type DrawTool = 'pen' | 'highlighter' | 'whiteout';
export const isDrawTool = (tool: Tool): tool is DrawTool => tool === 'pen' || tool === 'highlighter' || tool === 'whiteout';

export type Gesture =
  /** still: where the pointer last came to rest, on screen. snap: held still at the end of a shape, which made it a clean one; x and y are where the pen was then. */
  | { kind: 'draw'; tool: DrawTool; pointerId: number; points: number[]; pressure: number[] | null; width: number; still: { x: number; y: number }; snap: { shape: Recognised; x: number; y: number } | null }
  /** byButton: started by holding the stylus side button, so letting go of it goes back to drawing. wrote: it has taken something written, so it leaves white-out alone. */
  | { kind: 'erase'; pointerId: number; part: boolean; from: Item[]; working: Item[]; wrote: boolean; changed: boolean; byButton: boolean }
  | { kind: 'shape'; pointerId: number; x0: number; y0: number; points: number[] }
  | { kind: 'lasso'; pointerId: number; points: number[] }
  /** What the box is for: copying the bars, greying them out, or carrying them over to the next page. */
  | { kind: 'snip'; use: 'snip' | 'cut' | 'carry'; pointerId: number; x0: number; y0: number; x1: number; y1: number }
  /** grabbed: picked up by holding the pen on it, so it is let go of (unselected) when the pen lifts. */
  | { kind: 'move'; pointerId: number; ids: string[]; x0: number; y0: number; dx: number; dy: number; grabbed?: boolean }
  | { kind: 'scale'; pointerId: number; ids: string[]; box: Box; k: number };

export type GestureOf<K extends Gesture['kind']> = Extract<Gesture, { kind: K }>;

/** The stroke being drawn. Its path is kept up to date directly, through liveRef, not through this. */
export interface Live {
  tool: DrawTool;
  color: string;
  width: number;
  opacity: number;
  filled: boolean;
  d: string;
}

export interface Overlay {
  kind: 'shape' | 'lasso' | 'snip';
  d: string;
  color?: string;
  width?: number;
  opacity?: number;
}

export interface Transform {
  ids: string[];
  dx: number;
  dy: number;
  k: number;
  box?: Box;
}

export interface Editor {
  id: string | null;
  x: number;
  y: number;
  text: string;
  size: number;
  color: string;
}

export interface PageSize {
  w: number;
  h: number;
}

/** A place on the screen, as pointer events give it. */
export interface ScreenPoint {
  clientX: number;
  clientY: number;
}

/** A place on the page, in page points, and how many of those a screen pixel is. */
export interface Spot {
  x: number;
  y: number;
  perPx: number;
}

type Setter<T> = Dispatch<SetStateAction<T>>;

/** What AnnotationLayer knows about its page and hands to the gestures. */
export interface PageInput {
  scoreId: string;
  page: number;
  pt: PageSize;
  markScale: number;
  /** The markings as shown: hidden layers left out, at this score's marking size. */
  items: Item[];
  allItems: Item[];
  links: JumpLink[];
  flags: Flag[];
  annotating: boolean;
  tool: Tool;
}

/**
 * What the gesture functions share. A new one is made for each render, so its plain values are those of the
 * render whose handler (or timer) is running; what must be up to date between renders is in the refs.
 */
export interface AnnotationContext extends Pick<PageInput, 'scoreId' | 'page' | 'pt' | 'markScale' | 'flags' | 'annotating'> {
  svgRef: RefObject<SVGSVGElement | null>;
  liveRef: RefObject<SVGPathElement | null>;
  itemsRef: RefObject<Item[]>;
  /** Every marking on the page, hidden layers included: what gets saved. */
  allRef: RefObject<Item[]>;
  linksRef: RefObject<JumpLink[]>;
  gesture: RefObject<Gesture | null>;
  /** A press that has not turned into a gesture: it may end as a tap. */
  press: RefObject<{ pointerId: number; x: number; y: number; at: number } | null>;
  /** The text editor was open when this press began: the tap closes it rather than starting another. */
  closingEditor: RefObject<boolean>;
  /** A touch that stylus-only mode kept away from the ink, and the widest its contact has been. */
  blockedTouch: RefObject<{ pointerId: number; size: number } | null>;
  /** The touch that dropped a flag by being held. */
  flagged: RefObject<number | null>;

  holdTimer: RefObject<number>;
  grabTimer: RefObject<number>;
  flagTimer: RefObject<number>;
  liveFrame: RefObject<number>;

  live: Live | null;
  setLive: Setter<Live | null>;
  working: Item[] | null;
  setWorking: Setter<Item[] | null>;
  overlay: Overlay | null;
  setOverlay: Setter<Overlay | null>;
  /** Where the eraser is and how far it reaches, in page points, while erasing. */
  reach: { x: number; y: number; r: number } | null;
  setReach: Setter<{ x: number; y: number; r: number } | null>;
  transform: Transform | null;
  setTransform: Setter<Transform | null>;
  editor: Editor | null;
  setEditor: Setter<Editor | null>;
  /** The bar or letter being named. */
  placing: Place | null;
  setPlacing: Setter<Place | null>;
  placeInput: RefObject<HTMLInputElement | null>;

  /** What the tool would do, shown under a stylus (or the mouse) that hovers over the page before it touches. */
  hovering: boolean;
  setHovering: Setter<boolean>;
  hoverRef: RefObject<SVGGElement | null>;
  hoverAt: RefObject<string>;
}
