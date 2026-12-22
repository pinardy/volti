/**
 * How safe the library is in this browser, and how to make it safer.
 *
 * iPad and iPhone: Safari deletes what a site has stored after seven days of use without a visit to
 * that site. An app on the Home Screen is not subject to that, but it has storage of its own: scores
 * added in Safari are not in it, so they have to be moved with a backup.
 * Chrome and Edge: storage may be cleared when the device runs short of space, unless the browser
 * made it persistent, which it is readier to do for an installed app. That app shares the storage of
 * the browser it was installed from, so nothing has to be moved.
 */

export interface Keeping {
  /** Running as an app of its own, not in a browser tab. */
  installed: boolean;
  /** An iPad or iPhone, whichever the browser: they all store things as Safari does. */
  apple: boolean;
  /** The browser's offer to install the app, if it makes one. */
  offer: unknown;
  /** The browser has promised not to clear the storage by itself. Null until it has been asked. */
  persisted: boolean | null;
  /** The card was put away for good. Taken to be so until storage has said otherwise. */
  dismissed: boolean;
}

export function isAppleTouch({ userAgent, maxTouchPoints }: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>) {
  // An iPad says it is a Mac, but no Mac has a touch screen.
  return /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/** Which card to show, if any. Scores of the user's own: there is nothing to lose before that. */
export function cardFor({ installed, apple, offer, dismissed }: Omit<Keeping, 'persisted'>, ownScores: number) {
  if (installed || dismissed || !ownScores) return null;
  return apple ? 'home-screen' : offer ? 'install' : null;
}

/** Whether the library stays until the user deletes it. Being installed settles it only on iPad and iPhone; elsewhere it is for the browser to say. */
export const isKept = ({ installed, apple, persisted }: Pick<Keeping, 'installed' | 'apple' | 'persisted'>) => (apple ? installed : !!persisted);
