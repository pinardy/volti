import type { Change } from './merge';

/**
 * What has not been stored when the window goes. The database takes a moment, and on a full device much longer,
 * while a page that is closed or put away may not get another. localStorage is written on the spot, so the changes
 * wait there for the next start. It is small, so this is only for what would otherwise be lost.
 */

const PREFIX = 'volti-unsaved:';

export interface Unsaved {
  /** Where it is written down, to forget it by. */
  at: string;
  key: string;
  changes: Change[];
}

export function createNotebook() {
  // A window writes only its own, so that windows closed together do not write over each other.
  const mine = `${PREFIX}${Math.random().toString(36).slice(2)}:`;
  let written = new Set<string>();

  return {
    /** Have exactly this written down, and nothing from before. */
    write(all: Iterable<[key: string, changes: readonly Change[]]>) {
      const now = new Set<string>();
      for (const [key, changes] of all) {
        try {
          localStorage.setItem(mine + key, JSON.stringify(changes.map(({ before, after }) => ({ before, after }))));
          now.add(mine + key);
        } catch {
          // No room for this one. A smaller one may still fit.
        }
      }
      for (const at of written) if (!now.has(at)) forget(at);
      written = now;
    },
    isEmpty: () => !written.size,
  };
}

/** What earlier windows wrote down. */
export function findUnsaved(): Unsaved[] {
  const found: Unsaved[] = [];
  try {
    for (const at of Object.keys(localStorage)) {
      if (!at.startsWith(PREFIX)) continue;
      try {
        const changes = JSON.parse(localStorage.getItem(at) ?? '') as Change[];
        if (!Array.isArray(changes)) throw new Error('Not a list of changes');
        found.push({ at, key: at.slice(at.indexOf(':', PREFIX.length) + 1), changes });
      } catch {
        forget(at);
      }
    }
  } catch {
    // No localStorage here.
  }
  return found;
}

export function forget(at: string) {
  try {
    localStorage.removeItem(at);
  } catch {
    // Nor was it written.
  }
}
