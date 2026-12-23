import { gestureKnown, moment, type Hint } from '../hints';
import type { PagePoint, Settings } from '../types';
import { DEFAULT_SETTINGS } from './shared';
import type { Slice, State } from './state';

export interface ToastAction {
  label: string;
  run(): void;
}

type Panel = 'library' | 'search' | 'marks' | 'overview' | 'crop' | 'scan' | 'layers' | 'pages' | 'goto' | 'flags' | 'tips' | 'order' | null;

/** What hintStylusOnly has said: how often in this visit, and the last time. */
let stylusHints = 0;
let stylusHint: State['toast'] = null;
/** The message can be read and its button reached for this long (see Toast in App.tsx). */
const HINT_MS = 7000;

export interface InterfaceSlice {
  settings: Settings;
  panel: Panel;
  toolsOpen: boolean;
  /** The metronome or drone is sounding, so the practice tools stay alive while their card is closed. */
  toolsBusy: boolean;
  /** The beat the running metronome is on, for showing it outside the card. Null while it is stopped. */
  toolsBeat: { n: number; beat: number; beats: number; countIn: boolean } | null;
  barsVisible: boolean;
  /** The note that is open: one on the page, or (without an id) a new one about to be written at that spot. Or the words that go with a flag. */
  openNote: (PagePoint & { kind: 'note' | 'flag'; scoreId: string; id: string | null; anchor: { left: number; top: number; right: number; bottom: number } }) | null;
  /** The magnifying glass is on the page. */
  loupe: boolean;
  /** A message at the foot of the screen. It stays for a time that suits its length, or for `ms` (see toastMs). */
  toast: { text: string; at: number; action?: ToastAction; ms?: number } | null;
  /** The one-time picture of the tap zones has been dismissed. */
  gestureHintSeen: boolean;
  /** One-time hints that need not be shown (again): shown before, or about something the person does already. */
  hintsSeen: Hint[];
  /** Performance lock: only page turns and jump links work. */
  locked: boolean;
  /** Turn pages by turning your head (front camera). On for this visit only. */
  faceTurns: boolean;

  updateSettings(patch: Partial<Settings>): void;
  setPanel(panel: Panel): void;
  setToolsOpen(open: boolean): void;
  setToolsBusy(busy: boolean): void;
  setToolsBeat(beat: { n: number; beat: number; beats: number; countIn: boolean } | null): void;
  setBarsVisible(visible: boolean): void;
  setOpenNote(note: State['openNote']): void;
  setLoupe(on: boolean): void;
  /** `ms` is for a message that has to stay longer (or shorter) than its length and its button would give it. */
  showToast(text: string, action?: ToastAction, ms?: number): void;
  /** Explain why a finger left no mark, and offer to change that (a few times at most). Not for someone with a stylus: see annotation/stylus.ts. */
  hintStylusOnly(): void;
  /** A stylus is at work after all: take the offer away before the resting hand finds it. */
  dropStylusHint(): void;
  dismissGestureHint(): void;
  rememberHint(hint: Hint): void;
  setLocked(locked: boolean): void;
  setFaceTurns(on: boolean): void;
}

/** What is on screen around the page: settings, panels, bars, cards and messages. */
export const interfaceSlice: Slice<InterfaceSlice> = (set, get, { keeper }) => ({
  settings: DEFAULT_SETTINGS,
  panel: null,
  toolsOpen: false,
  toolsBusy: false,
  toolsBeat: null,
  barsVisible: true,
  openNote: null,
  loupe: false,
  toast: null,
  gestureHintSeen: false,
  hintsSeen: [],
  locked: false,
  faceTurns: false,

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

  setPanel(panel) {
    set({ panel });
  },

  setToolsOpen(toolsOpen) {
    set({ toolsOpen });
  },

  setToolsBusy(toolsBusy) {
    if (get().toolsBusy !== toolsBusy) set({ toolsBusy });
  },

  setToolsBeat(toolsBeat) {
    set({ toolsBeat });
  },

  setBarsVisible(barsVisible) {
    if (barsVisible && !get().barsVisible) moment('pause');
    set({ barsVisible });
  },

  setOpenNote(openNote) {
    // What is written is put on the page when the card closes, so there has to be a page to put it on.
    if (openNote?.kind === 'note') keeper.startPage(openNote.scoreId, openNote.page);
    set({ openNote });
  },

  setLoupe(loupe) {
    if (loupe) gestureKnown('loupe');
    set({ loupe });
  },

  showToast(text, action, ms) {
    set({ toast: { text, at: Date.now(), action, ms } });
  },

  hintStylusOnly() {
    // While it is up, another stroke must not swap the button under the finger that goes for it, nor use up a turn.
    const up = !!stylusHint && get().toast === stylusHint && Date.now() - stylusHint.at < HINT_MS;
    if (up || stylusHints >= 3) return;
    stylusHints += 1;
    get().showToast('Drawing with a finger is off.', {
      label: 'Turn on',
      run() {
        // Now they know: turning it off again later is a choice, not a puzzle.
        stylusHints = 3;
        get().updateSettings({ stylusOnly: false });
        get().showToast('Your finger draws now. To go back, tap ⋯ on the palette and turn off Draw with a finger.');
      },
    });
    stylusHint = get().toast;
  },

  dropStylusHint() {
    if (stylusHint && get().toast === stylusHint) set({ toast: null });
  },

  dismissGestureHint() {
    if (get().gestureHintSeen) return;
    set({ gestureHintSeen: true });
    keeper.saveOwn('gestureHintSeen', null, true);
  },

  rememberHint(hint) {
    const before = get().hintsSeen;
    if (before.includes(hint)) return;
    const hintsSeen = [...before, hint];
    set({ hintsSeen });
    keeper.saveOwn('hintsSeen', before, hintsSeen);
  },

  setLocked(locked) {
    // Said as the bars go, because the only way back is a press and hold nobody would guess.
    if (locked && !get().locked) get().showToast('Locked. Press and hold the lock in the corner to unlock.');
    set({ locked, loupe: false, openNote: null, annotating: false, selection: null, pendingLink: null, panel: null, toolsOpen: false, barsVisible: !locked });
  },

  setFaceTurns(faceTurns) {
    set({ faceTurns });
  },
});
