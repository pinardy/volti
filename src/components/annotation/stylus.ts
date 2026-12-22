import { getValue, setValue } from '../../db';

/*
 * Whether this device has a stylus. Remembered between visits: on the first page of the next one, the hand
 * may rest before the stylus has touched anything.
 */
const KEY = 'stylusSeen';
let seen = false;

/** Anywhere counts, on a button or just above the page as well: it is the stylus being there that matters. */
const notice = (e: PointerEvent) => {
  if (e.pointerType !== 'pen') return;
  seen = true;
  document.removeEventListener('pointerdown', notice, true);
  document.removeEventListener('pointermove', notice, true);
  // Not worth a warning when it fails: it is noticed again next time.
  setValue(KEY, true).catch(() => {});
};
document.addEventListener('pointerdown', notice, true);
document.addEventListener('pointermove', notice, true);

export async function hasStylus(): Promise<boolean> {
  // Looked at again after reading, as the stylus may have come down meanwhile.
  const before = seen || (await getValue<boolean>(KEY).catch(() => false));
  return seen || !!before;
}
