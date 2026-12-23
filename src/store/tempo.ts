import { followMark, type PlayingTempo } from '../tempo';
import { pageKey } from '../turning';
import type { Item, PagePoint } from '../types';
import type { Slice } from './state';

/** A tempo mark while it is being set: where it is, and the tempo and the bar it has for now. */
export interface TempoEdit extends PagePoint {
  scoreId: string;
  /** Null for a new mark, which is put on the page when its card closes. */
  id: string | null;
  bpm: number;
  beats?: number;
  /** Where the mark is on screen, for the card to hang from. */
  anchor: { left: number; top: number; right: number; bottom: number };
}

export interface TempoSlice {
  /** The tempo mark that is being set. The page shows it as it is here, and it is saved when the card closes. */
  tempoEdit: TempoEdit | null;
  /** The tempo mark the metronome is playing from. Null when it is stopped, or was started by hand. */
  tempoPlaying: PlayingTempo | null;

  setTempoEdit(edit: TempoEdit | null): void;
  /** Start the metronome from a mark, or (null) stop the one it is playing from. The metronome itself is in ToolsCard. */
  playTempo(mark: PlayingTempo | null): void;
}

/** Tempo marks: the one being set and the one playing. Both are for this visit only. */
export const tempoSlice: Slice<TempoSlice> = (set, get, { keeper }) => ({
  tempoEdit: null,
  tempoPlaying: null,

  setTempoEdit(tempoEdit) {
    // The mark is put on the page when the card closes, so there has to be a page to put it on.
    if (tempoEdit) keeper.startPage(tempoEdit.scoreId, tempoEdit.page);
    set({ tempoEdit });
  },

  playTempo(tempoPlaying) {
    if (tempoPlaying || get().tempoPlaying) set({ tempoPlaying });
  },
});

type Shown = Pick<TempoSlice, 'tempoPlaying'> & { items: Record<string, Item[]>; locked: boolean };

/**
 * The playing mark, kept in step with its page: erased or undone it stops, set to another tempo it plays that.
 * The lock puts the metronome away, so no mark plays under it.
 */
export function playingAfter(state: Shown, previous: Shown): PlayingTempo | null {
  const playing = state.tempoPlaying;
  if (!playing || state.locked) return null;
  const key = pageKey(playing.scoreId, playing.page);
  const items = state.items[key];
  // A page that is not in memory (its score was closed) says nothing about the mark.
  if (!items || (items === previous.items[key] && playing === previous.tempoPlaying)) return playing;
  return followMark(playing, items);
}
