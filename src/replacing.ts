import { forgetCover } from './covers';
import * as db from './db';
import { failureText } from './failure';
import { sameScore } from './openWith';
import { PasswordDeclined, inspectPdf, pageSizesOf } from './pdf';
import { ORDER_LOST, afterReplace, orderOf } from './playOrder';
import { ScoreChanged, questionFor, swapBack, swapPdf, type Size, type Swap } from './replacePdf';
import { useStore } from './store';
import { UNDO_MS } from './store/library';

/**
 * "Replace the PDF…" in a score's details: another file takes the place of the score's PDF, and the score
 * keeps its markings, bookmarks, folders, setlists and its place among the tabs (see replacePdf.ts for what
 * happens to them).
 *
 * The new file and the fitted markings are stored together, at once. Until the time to undo is up, the old
 * file and what was stored with it are held here, in memory only: leaving the page ends the chance to undo,
 * and nothing is left to finish, as storage has had the whole replacement from the start.
 */
const undoable = new Map<string, Swap>();

/** A PDF that has been read and can take a score's place. */
export interface Replacement {
  /** What to ask first, when the new file has another number of pages. Null when there is nothing to ask. */
  question: string | null;
  /** Do it, and say what happened. */
  run(): Promise<void>;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isFull = (error: unknown) => error instanceof DOMException && error.name === 'QuotaExceededError';
/** Markings still on their way to storage are waited for this long. */
const SAVING_MS = 3000;

/** Show the score as it is stored now, here and in the other windows, with nothing left of the old pages. */
async function showStored(scoreId: string) {
  forgetCover(scoreId);
  // If reading fails here, what is stored is right all the same, and is shown the next time anything is read.
  await useStore
    .getState()
    .pagesEdited(scoreId)
    .catch(() => {});
}

/**
 * Read a file that is to take the place of a score's PDF. Null when it cannot: the reason has been said,
 * and the score is as it was.
 */
export async function readReplacement(scoreId: string, file: File): Promise<Replacement | null> {
  const { scores, showToast, askPassword } = useStore.getState();
  const score = scores[scoreId];
  if (!score) return null;
  const rev = score.rev ?? 0;
  const unchanged = `so “${score.name}” is as it was`;

  // The library holds each PDF once, and a file is known by its bytes (see openWith.ts).
  const same = await sameScore(file).catch(() => null);
  if (same) {
    showToast(same === scoreId ? `“${score.name}” has this PDF already.` : `That PDF is already in your library as “${scores[same]?.name ?? 'another score'}”.`);
    return null;
  }

  let buffer: ArrayBuffer;
  let now: Size[];
  try {
    // A protected file is kept as an unlocked copy, as when it is added.
    ({ buffer } = await inspectPdf(await file.arrayBuffer(), (wrong) => askPassword(file.name, wrong, 'Cancel')));
    now = await pageSizesOf(buffer);
    if (!now.length) throw new Error('No pages');
  } catch (error) {
    showToast(error instanceof PasswordDeclined ? `“${file.name}” needs its password, ${unchanged}.` : `“${file.name}” could not be read as a PDF, ${unchanged}.`);
    return null;
  }

  let was: Size[] = [];
  let records: db.StoredScore['records'];
  try {
    const old = await db.getFile(scoreId);
    // A file that can no longer be read is a good reason to replace it: its markings then stay where they are, in points.
    if (old) was = await pageSizesOf(old, now.length).catch(() => []);
    records = await db.getAllItems(scoreId);
  } catch {
    showToast(`The score could not be read from this device, ${unchanged}. Close Volti, open it again and retry.`);
    return null;
  }

  return {
    question: questionFor({ score, records }, now.length),
    async run() {
      const { isSaving } = useStore.getState();
      // The markings are fitted as they are stored, so the last strokes have to be there first.
      for (let waited = 0; isSaving(scoreId); waited += 100) {
        if (waited >= SAVING_MS) {
          showToast(`Your latest changes to “${score.name}” are not saved yet, so its PDF was not replaced. Try again in a moment.`);
          return;
        }
        await pause(100);
      }
      let swap: Swap | null;
      try {
        swap = await swapPdf(scoreId, buffer, rev, was, now);
      } catch (error) {
        if (error instanceof ScoreChanged) showToast(`The pages of “${score.name}” were changed just now, so its PDF was not replaced. Try again.`);
        else if (isFull(error)) showToast(`No storage left for “${file.name}”, ${unchanged}. Delete some scores and try again.`);
        else showToast(failureText(error, `The PDF could not be replaced, ${unchanged}.`));
        return;
      }
      if (!swap) {
        showToast(`“${score.name}” is no longer in the library, so nothing was replaced.`);
        return;
      }
      await showStored(scoreId);
      // Ask the browser not to evict stored scores under storage pressure.
      navigator.storage?.persist?.().catch(() => {});

      const done = swap;
      const pages = done.after.score.pageCount;
      let text = pages === done.before.score.pageCount ? 'PDF replaced. Your markings are where they were.' : `PDF replaced. It has ${pages} ${pages === 1 ? 'page' : 'pages'} now, with your markings on the same page numbers.`;
      if (afterReplace(orderOf(done.before.score), done.before.score.pageCount, pages).lost) text += ` ${ORDER_LOST}`;
      const old = done.before.file;
      // A score whose file was missing has nothing to go back to.
      if (!old) {
        showToast(text);
        return;
      }
      undoable.set(scoreId, done);
      // Held a little longer than the message shows, so its button never comes too late.
      setTimeout(() => undoable.get(scoreId) === done && undoable.delete(scoreId), UNDO_MS + 500);
      showToast(text, { label: 'Undo', run: () => void undo(scoreId, done, old) });
    },
  };
}

async function undo(scoreId: string, swap: Swap, old: ArrayBuffer) {
  const { showToast } = useStore.getState();
  if (undoable.get(scoreId) !== swap) return;
  undoable.delete(scoreId);
  try {
    if (!(await swapBack(scoreId, swap, old))) return;
  } catch (error) {
    if (error instanceof ScoreChanged) showToast('The pages have been changed since, so the old PDF was not put back.');
    else showToast(isFull(error) ? 'No storage left to put the old PDF back. The new one stays.' : 'The old PDF could not be put back. The new one stays.');
    return;
  }
  await showStored(scoreId);
  showToast('The old PDF is back, with your markings as they were.');
}
