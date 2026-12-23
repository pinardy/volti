import type { Tool } from './types';

export const INK_COLORS = ['#1f2023', '#c8362b', '#2456c9', '#1d8a4e', '#8a3fc9'];
export const HIGHLIGHT_COLORS = ['#ffd60a', '#ff9a3d', '#62d874', '#5cbcff', '#ff7ab8'];
/** Five sizes for each tool, smallest first. The middle three are the sizes there used to be. */
export const PEN_WIDTHS = [0.7, 1.1, 2, 3.4, 5.4];
export const HIGHLIGHT_WIDTHS = [5, 8, 13, 20, 30];
/** White-out is as wide as what it covers is tall: a bowing or a dot, a fingering (the middle size), a line of words, a staff. */
export const WHITEOUT_WIDTHS = [4, 7, 11, 17, 26];
/** What white-out is saved and exported as. On screen it takes the colour of the paper. */
export const PAPER_WHITE = '#ffffff';
export const TEXT_SIZES = [8, 10, 14, 20, 28];
export const STAMP_SIZES = [10, 13, 18, 26, 36];
/** Eraser reach in screen pixels; erasing part of a line uses two thirds of it. */
export const ERASER_RADII = [5, 7, 9, 14, 22];
export const SIZE_NAMES = ['Extra small', 'Small', 'Medium', 'Large', 'Extra large'];
export const MEDIUM = 2;

/** The tools whose markings come in sizes. Each remembers its own. */
export type SizedTool = 'pen' | 'highlighter' | 'eraser' | 'shape' | 'text' | 'stamp' | 'whiteout';
export const isSized = (tool: Tool): tool is SizedTool => !['select', 'snip', 'link', 'note', 'cut', 'place', 'carry', 'tempo'].includes(tool);

/** The tools whose lines can be made fainter. */
export type FadingTool = 'pen' | 'highlighter' | 'shape';
export const isFading = (tool: Tool): tool is FadingTool => tool === 'pen' || tool === 'highlighter' || tool === 'shape';
export const MIN_OPACITY = 0.2;

/** Width of a note's icon, in points, before the score's marking size. */
export const NOTE_SIZE = 18;

/** Tools whose marks take the colour in hand. Select does so only for what is selected. */
export const takesColour = (tool: Tool) => !['eraser', 'snip', 'link', 'note', 'cut', 'place', 'carry', 'whiteout'].includes(tool);
/** The tools for a quick mark in rehearsal. They keep fixed places on the palette; the rest share one. */
export const isQuickTool = (tool: Tool) => tool === 'pen' || tool === 'highlighter' || tool === 'eraser';

/** How many recent stamps are kept. */
export const MAX_RECENT_STAMPS = 6;
/** How many colours of your own are kept beside the built-in ones. */
export const MAX_CUSTOM_COLORS = 3;
