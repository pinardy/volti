import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSaver, type WaitingChange } from '../../src/saving';

let broken: (key: string) => boolean;
let stored: Record<string, unknown[]>;
const trouble = vi.fn();
const recovered = vi.fn();
let saver: ReturnType<typeof createSaver>;
let write: ReturnType<typeof vi.fn<(key: string, changes: WaitingChange[]) => Promise<unknown>>>;
const save = (key: string, after: unknown, quiet = false) => saver.save(key, { before: null, after, quiet });

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  broken = () => false;
  stored = {};
  write = vi.fn(async (key: string, changes: WaitingChange[]) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (broken(key)) throw new Error('no');
    (stored[key] ??= []).push(...changes.map((c) => c.after));
  });
  saver = createSaver({ write, saved: () => {}, trouble, recovered });
});
afterEach(() => vi.useRealTimers());

it('stores changes to one thing in order, those made meanwhile together', async () => {
  for (const n of [1, 2, 3]) save('p', n);
  expect(saver.waiting('p').length).toBe(3);
  await vi.advanceTimersByTimeAsync(20);
  expect(stored).toEqual({ p: [1, 2, 3] });
  expect(write).toHaveBeenCalledTimes(2);
  expect(saver.waiting('p')).toEqual([]);
});

it('gets over a hiccup without a word', async () => {
  broken = () => write.mock.calls.length === 1;
  save('p', 1);
  await vi.advanceTimersByTimeAsync(400);
  expect(stored).toEqual({ p: [1] });
  expect(trouble).not.toHaveBeenCalled();
  expect(recovered).not.toHaveBeenCalled();
});

it('warns once, keeps everything, and saves it in order when writing works again', async () => {
  broken = () => true;
  for (const n of [1, 2, 3]) {
    save('p', n);
    save('q', n);
    await vi.advanceTimersByTimeAsync(1000);
  }
  await vi.advanceTimersByTimeAsync(60_000);
  expect(trouble).toHaveBeenCalledTimes(1);
  broken = () => false;
  // The next change of anything is enough: nobody has to wait for the pause to be over.
  save('other', 1);
  await vi.advanceTimersByTimeAsync(20);
  expect(stored).toEqual({ other: [1], p: [1, 2, 3], q: [1, 2, 3] });
  expect(recovered).toHaveBeenCalledTimes(1);
  // A new spell of trouble is worth a new warning.
  broken = () => true;
  save('p', 4);
  await vi.advanceTimersByTimeAsync(1000);
  expect(trouble).toHaveBeenCalledTimes(2);
});

it('tries again by itself', async () => {
  broken = () => true;
  save('p', 1);
  await vi.advanceTimersByTimeAsync(1000);
  broken = () => false;
  await vi.advanceTimersByTimeAsync(30_000);
  expect(stored).toEqual({ p: [1] });
});

it('does not warn about housekeeping, nor say all is well while something is still unsaved', async () => {
  broken = (key) => key !== 'q';
  save('p', 1, true);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(trouble).not.toHaveBeenCalled();
  save('p', 2);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(trouble).toHaveBeenCalledTimes(1);
  save('q', 1);
  await vi.advanceTimersByTimeAsync(20);
  expect(recovered).not.toHaveBeenCalled();
});

it('lets go of what no longer exists', async () => {
  broken = () => true;
  save('p', 1);
  await vi.advanceTimersByTimeAsync(20);
  saver.drop((key) => key === 'p');
  broken = () => false;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(stored).toEqual({});
});
