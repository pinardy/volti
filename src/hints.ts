/**
 * One-time hints: a gesture nobody would guess, mentioned once ever, just after doing the same thing the long way round.
 * The rest of the app only says what happened (`moment`) or that a gesture was used (`gestureKnown`); when to speak up is decided here.
 */
export type Hint = 'undo' | 'straighten' | 'grab' | 'flag' | 'loupe';

interface Rule {
  text: string;
  /** How many of its moments there have to be in one visit. */
  times: number;
  /** And how long since the first of them. */
  after?: number;
}

export const HINTS: Record<Hint, Rule> = {
  undo: { text: 'You can also undo by tapping the page with two fingers.', times: 2 },
  straighten: { text: 'To tidy up a line or circle, hold still at the end before you lift.', times: 4 },
  grab: { text: 'With the pen in hand, press and hold a marking to pick it up and move it.', times: 1 },
  flag: { text: 'Something to practise? Press and hold a finger on the spot to flag it.', times: 4, after: 3 * 60_000 },
  loupe: { text: 'For a cramped passage there is also a magnifying glass, in the ⋯ menu.', times: 2 },
};

/** What may lead to a hint. Turning pages only counts: the hint waits for a pause, as nobody reads one while playing. */
const MOMENTS = {
  undoButton: { hint: 'undo', counts: true, offers: true },
  roughShape: { hint: 'straighten', counts: true, offers: true },
  selectMove: { hint: 'grab', counts: true, offers: true },
  turn: { hint: 'flag', counts: true, offers: false },
  pause: { hint: 'flag', counts: false, offers: true },
  zoom: { hint: 'loupe', counts: true, offers: true },
} as const satisfies Record<string, { hint: Hint; counts: boolean; offers: boolean }>;
export type Moment = keyof typeof MOMENTS;

/** A hint waits until nothing has touched the screen for this long. */
export const LULL_MS = 1200;
/** If the screen is still busy after this long, the hint is left for the next such moment. */
export const PATIENCE_MS = 10_000;
const LOOK_AGAIN_MS = 400;
/** One hint a visit. An installed app may stay open for days, so a visit is over after this long. */
export const VISIT_MS = 4 * 60 * 60_000;

/** What the hints need to know of the app. */
export interface HintHost {
  /** Not shown before, and of use to this person on this device. */
  wanted(hint: Hint): boolean;
  /** Nothing is in the way: not locked, no panel, no other message. */
  free(hint: Hint): boolean;
  show(text: string): void;
  remember(hint: Hint): void;
}

export function createHints(host: HintHost) {
  const counted = new Map<Hint, { times: number; since: number }>();
  const pressed = new Set<number>();
  let touchedAt = -Infinity;
  let shownAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const wait = (hint: Hint, until: number, ms: number) => {
    timer = setTimeout(() => {
      timer = undefined;
      if (!host.wanted(hint)) return;
      const now = Date.now();
      if (!pressed.size && now - touchedAt >= LULL_MS && host.free(hint)) {
        shownAt = now;
        host.remember(hint);
        host.show(HINTS[hint].text);
      } else if (now < until) wait(hint, until, LOOK_AGAIN_MS);
    }, ms);
  };

  return {
    moment(name: Moment) {
      const { hint, counts, offers } = MOMENTS[name];
      const now = Date.now();
      if (!host.wanted(hint)) return;
      const count = counted.get(hint) ?? { times: 0, since: now };
      if (counts) counted.set(hint, { ...count, times: count.times + 1 });
      const { times, after = 0 } = HINTS[hint];
      const enough = count.times + Number(counts) >= times && now - count.since >= after;
      if (offers && enough && timer === undefined && now - shownAt >= VISIT_MS) wait(hint, now + PATIENCE_MS, LULL_MS);
    },
    /** The person uses the gesture already, so there is nothing to tell. */
    known(hint: Hint) {
      if (host.wanted(hint)) host.remember(hint);
    },
    press(pointerId: number, primary: boolean) {
      // Should the end of an earlier press have been missed, a new first finger shows that it is over.
      if (primary) pressed.clear();
      pressed.add(pointerId);
      touchedAt = Date.now();
    },
    release(pointerId: number) {
      pressed.delete(pointerId);
      touchedAt = Date.now();
    },
    stop: () => clearTimeout(timer),
  };
}

let hints: ReturnType<typeof createHints> | null = null;

export const moment = (name: Moment) => hints?.moment(name);
export const gestureKnown = (hint: Hint) => hints?.known(hint);

/** Start listening for moments. Returns how to stop. */
export function startHints(host: HintHost) {
  const mine = (hints = createHints(host));
  const down = (e: PointerEvent) => mine.press(e.pointerId, e.isPrimary);
  const up = (e: PointerEvent) => mine.release(e.pointerId);
  window.addEventListener('pointerdown', down, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  return () => {
    mine.stop();
    hints = null;
    window.removeEventListener('pointerdown', down, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
  };
}

const TEXTS = new Set(Object.values(HINTS).map((h) => h.text));

/**
 * How long a message stays. One that offers an action stays long enough to be read and reached, and so does a hint,
 * which is never shown again. A long one, such as what was left out of an import, stays longer too.
 * One that says what the next turn will do stays for as long as that holds (`ms`).
 */
export const toastMs = (toast: { text: string; action?: unknown; ms?: number }) => toast.ms ?? (toast.action || TEXTS.has(toast.text) ? 7000 : Math.min(12_000, Math.max(2600, toast.text.length * 60)));
