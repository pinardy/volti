import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHints, HINTS, LULL_MS, PATIENCE_MS, toastMs, VISIT_MS, type Hint, type Moment } from '../../src/hints';

/** The app as the hints see it. `seen` is what the device remembers. */
function setUp(seen: Hint[] = []) {
  const shown: string[] = [];
  const app = { free: true };
  const hints = createHints({
    wanted: (hint) => !seen.includes(hint),
    free: () => app.free,
    show: (text) => void shown.push(text),
    remember: (hint) => void seen.push(hint),
  });
  const often = (name: Moment, times: number) => {
    for (let i = 0; i < times; i++) hints.moment(name);
  };
  return { hints, app, seen, shown, often };
}
const wait = (ms: number) => vi.advanceTimersByTime(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('one-time hints', () => {
  it('come after enough moments, once things are quiet, and are remembered', () => {
    const { shown, seen, often } = setUp();
    often('undoButton', HINTS.undo.times - 1);
    wait(PATIENCE_MS);
    expect(shown).toEqual([]);
    often('undoButton', 1);
    expect(shown).toEqual([]);
    wait(LULL_MS);
    expect(shown).toEqual([HINTS.undo.text]);
    expect(seen).toEqual(['undo']);
  });

  it('are never shown twice, also in a later visit', () => {
    const { shown, seen, often } = setUp();
    often('selectMove', 1);
    wait(LULL_MS);
    wait(VISIT_MS);
    often('selectMove', 9);
    wait(PATIENCE_MS);
    expect(shown).toHaveLength(1);
    const later = setUp(seen);
    later.often('selectMove', 9);
    wait(PATIENCE_MS);
    expect(later.shown).toEqual([]);
  });

  it('come one to a visit', () => {
    const { shown, often } = setUp();
    often('selectMove', 1);
    wait(LULL_MS);
    often('undoButton', 5);
    wait(PATIENCE_MS);
    expect(shown).toEqual([HINTS.grab.text]);
    wait(VISIT_MS);
    often('undoButton', 1);
    wait(LULL_MS);
    expect(shown).toEqual([HINTS.grab.text, HINTS.undo.text]);
  });

  it('are not for someone who uses the gesture, even when it was about to be mentioned', () => {
    const { hints, shown, seen, often } = setUp();
    often('roughShape', HINTS.straighten.times);
    hints.known('straighten');
    hints.known('straighten');
    wait(PATIENCE_MS);
    expect(shown).toEqual([]);
    expect(seen).toEqual(['straighten']);
  });

  it('wait for a stroke to end and the hand to rest', () => {
    const { hints, shown, often } = setUp();
    often('roughShape', HINTS.straighten.times);
    wait(LULL_MS / 2);
    hints.press(1, true);
    wait(LULL_MS * 2);
    expect(shown).toEqual([]);
    hints.release(1);
    wait(LULL_MS / 2);
    expect(shown).toEqual([]);
    wait(LULL_MS);
    expect(shown).toHaveLength(1);
  });

  it('are not held up for good by a finger whose lifting went unnoticed', () => {
    const { hints, shown, often } = setUp();
    hints.press(1, true);
    hints.press(2, true);
    hints.release(2);
    often('selectMove', 1);
    wait(LULL_MS * 2);
    expect(shown).toHaveLength(1);
  });

  it('are put off while something is in the way, and left for another time when it stays', () => {
    const { app, shown, seen, often } = setUp();
    app.free = false;
    often('selectMove', 1);
    wait(PATIENCE_MS * 2);
    app.free = true;
    wait(PATIENCE_MS * 2);
    expect(shown).toEqual([]);
    expect(seen).toEqual([]);
    often('selectMove', 1);
    wait(LULL_MS);
    expect(shown).toHaveLength(1);
  });

  it('speak of flags only in a pause, after some minutes of turning pages', () => {
    const { shown, often } = setUp();
    often('pause', 9);
    often('turn', 20);
    often('pause', 1);
    wait(PATIENCE_MS);
    expect(shown).toEqual([]);
    wait(HINTS.flag.after!);
    often('turn', 1);
    wait(PATIENCE_MS);
    expect(shown).toEqual([]);
    often('pause', 1);
    wait(LULL_MS);
    expect(shown).toEqual([HINTS.flag.text]);
  });
});

describe('how long a message stays', () => {
  it('is longer for one with an action, a hint, or a lot to read', () => {
    expect(toastMs({ text: 'Undone' })).toBe(2600);
    expect(toastMs({ text: 'Deleted', action: {} })).toBe(7000);
    for (const { text } of Object.values(HINTS)) expect(toastMs({ text })).toBe(7000);
    expect(toastMs({ text: 'x'.repeat(1000) })).toBe(12_000);
  });
  it('is as long as it is told to be, when what it says holds for that long', () => {
    expect(toastMs({ text: 'Turn again', ms: 8000 })).toBe(8000);
    expect(toastMs({ text: 'x'.repeat(1000), ms: 8000 })).toBe(8000);
  });
});
