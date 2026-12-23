import { deleteValue, getValue, setValue } from './db';

/**
 * Which tabs are open, and the page each is at, for the next visit. The device remembers the last
 * window used; a window also remembers its own, so that reloading one of two does not give it the other's.
 */
export interface Session {
  tabs: string[];
  activeId: string | null;
  /** The page of each open score. Only in what a window remembers: the device keeps it with the score. */
  pages?: Record<string, number>;
  /** Where each open score is in its play order, for those that have one. Only in what a window remembers. */
  steps?: Record<string, number>;
}

const KEY = 'session';

export async function recallSession(): Promise<Session | undefined> {
  try {
    const own = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Session | null;
    if (Array.isArray(own?.tabs)) return own;
  } catch {
    // Not allowed here, or not readable: the device's will do.
  }
  return getValue<Session>(KEY);
}

export function rememberSession({ tabs, activeId, pages, steps }: Required<Session>, tabsChanged: boolean) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ tabs, activeId, pages, steps } satisfies Session));
  } catch {
    // Private browsing or full: only the device remembers.
  }
  // Not worth a warning when it fails: next time the app opens with other tabs.
  if (tabsChanged) void setValue(KEY, { tabs, activeId } satisfies Session).catch(() => {});
}

/** Open with no scores next time, in this window too. */
export async function forgetSession() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was remembered here then.
  }
  await deleteValue(KEY);
}
