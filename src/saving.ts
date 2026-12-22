import type { Change } from './merge';

/**
 * Changes on their way to storage. A change is shown at once and waits here until it is stored.
 * Changes to the same thing are stored in the order they were made. What cannot be stored, because
 * the device is full say, is kept and tried again: after a pause, and as soon as anything else is saved.
 */

/** A `quiet` change is housekeeping, such as the page a score was left at: nobody needs a warning about it, and other windows need not know. */
export type WaitingChange = Change & { quiet?: boolean };

interface Job {
  waiting: WaitingChange[];
  busy: boolean;
  failures: number;
  timer?: ReturnType<typeof setTimeout>;
}

/** How long to wait before trying again, by how often it has failed. */
const AGAIN_MS = [300, 2000, 8000, 30_000];
/** A single failure may be a hiccup. This many are worth a warning. */
const WARN_AT = 2;

export interface SaverHost {
  /** Store the changes to one thing, all or none. */
  write(key: string, changes: WaitingChange[]): Promise<unknown>;
  /** They are stored, and no longer waiting. `stored` is what `write` gave. */
  saved(key: string, stored: unknown, changes: WaitingChange[]): void;
  /** Saving does not work. Told once, until it works again. */
  trouble(error: unknown): void;
  /** Everything that could not be saved now is. */
  recovered(): void;
}

export function createSaver(host: SaverHost) {
  const jobs = new Map<string, Job>();
  let warned = false;

  const attempt = async (key: string, job: Job): Promise<void> => {
    clearTimeout(job.timer);
    job.busy = true;
    const batch = [...job.waiting];
    let stored: unknown;
    try {
      stored = await host.write(key, batch);
    } catch (error) {
      job.busy = false;
      if (jobs.get(key) !== job) return;
      job.failures++;
      job.timer = setTimeout(() => void attempt(key, job), AGAIN_MS[Math.min(job.failures, AGAIN_MS.length) - 1]);
      if (!warned && job.failures >= WARN_AT && job.waiting.some((c) => !c.quiet)) {
        warned = true;
        host.trouble(error);
      }
      return;
    }
    job.busy = false;
    if (jobs.get(key) !== job) return;
    job.failures = 0;
    job.waiting.splice(0, batch.length);
    if (job.waiting.length) void attempt(key, job);
    else jobs.delete(key);
    host.saved(key, stored, batch);
    // Writing works, and something may have been deleted to make room.
    const failing = [...jobs].filter(([, other]) => other.failures);
    if (warned && !failing.some(([, other]) => other.waiting.some((c) => !c.quiet))) {
      warned = false;
      host.recovered();
    }
    for (const [otherKey, other] of failing) if (!other.busy) void attempt(otherKey, other);
  };

  return {
    save(key: string, change: WaitingChange) {
      let job = jobs.get(key);
      if (!job) jobs.set(key, (job = { waiting: [], busy: false, failures: 0 }));
      job.waiting.push(change);
      if (!job.busy) void attempt(key, job);
    },
    /** What has been changed and not been stored yet. */
    waiting: (key: string): readonly WaitingChange[] => jobs.get(key)?.waiting ?? [],
    /** Everything that somebody would miss if the window closed now. */
    unsaved: (): [key: string, changes: WaitingChange[]][] => [...jobs].map(([key, job]): [string, WaitingChange[]] => [key, job.waiting.filter((c) => !c.quiet)]).filter(([, changes]) => changes.length),
    /** Let go of the changes to things that no longer exist. */
    drop(isGone: (key: string) => boolean) {
      for (const [key, job] of [...jobs]) {
        if (!isGone(key)) continue;
        clearTimeout(job.timer);
        jobs.delete(key);
      }
    },
  };
}
