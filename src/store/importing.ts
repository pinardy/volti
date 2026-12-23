import * as db from '../db';
import { PasswordDeclined, inspectPdf } from '../pdf';
import { EMPTY_NAME, titleFromFile, written } from '../titles';
import { uid, type Score } from '../types';
import type { Slice } from './state';

export interface ImportingSlice {
  /** A PDF being added, or put in a score's place, needs its password. `decline` is what the way out is called. */
  passwordAsk: { fileName: string; wrong: boolean; decline: string; answer(password: string | null): void } | null;
  /** Progress of an import of several files. */
  importing: { done: number; total: number } | null;

  importFiles(files: File[]): Promise<void>;
  /** Ask for the password of a PDF. Null when the person gives up. */
  askPassword(fileName: string, wrong: boolean, decline?: string): Promise<string | null>;
}

/** How many imports are under way. A single file has no progress to show, and is not to be interrupted either. */
let underWay = 0;
export const isImporting = () => underWay > 0;

export const importingSlice: Slice<ImportingSlice> = (set, get, { keeper }) => {
  const askPassword = (fileName: string, wrong: boolean, decline = 'Do not add') =>
    new Promise<string | null>((resolve) => {
      const answer = (password: string | null) => {
        set({ passwordAsk: null });
        resolve(password);
      };
      set({ passwordAsk: { fileName, wrong, decline, answer } });
    });

  return {
    passwordAsk: null,
    importing: null,
    askPassword,

    async importFiles(files) {
      const added: string[] = [];
      underWay++;
      if (files.length > 1) set({ importing: { done: 0, total: files.length } });
      for (const [index, file] of files.entries()) {
        try {
          // A protected file is kept as an unlocked copy, so it opens, exports and can be edited like any other.
          const { pages: pageCount, title, author, buffer } = await inspectPdf(await file.arrayBuffer(), (wrong) => askPassword(file.name, wrong));
          const fromName = titleFromFile(file.name);
          const score: Score = {
            id: uid(),
            // The file name is the title, unless it says nothing and the PDF carries a real one.
            name: EMPTY_NAME.test(fromName) && written(title) ? title : fromName,
            ...(written(author) ? { composer: author } : {}),
            pageCount,
            addedAt: Date.now(),
            bytes: buffer.byteLength,
            lastPage: 1,
            bookmarks: [],
            links: [],
          };
          await db.putFile(score.id, buffer);
          await db.putScore(score);
          keeper.tell(`score:${score.id}`);
          set((s) => ({
            scores: { ...s.scores, [score.id]: score },
            positions: { ...s.positions, [score.id]: { page: 1, half: false } },
          }));
          added.push(score.id);
        } catch (error) {
          const full = error instanceof DOMException && error.name === 'QuotaExceededError';
          if (error instanceof PasswordDeclined) get().showToast(`“${file.name}” was not added: it needs its password.`);
          else get().showToast(full ? `No storage left for “${file.name}”. Delete some scores and try again.` : `“${file.name}” could not be read as a PDF.`);
        }
        if (files.length > 1) set({ importing: { done: index + 1, total: files.length } });
      }
      underWay--;
      set({ importing: null });
      if (added.length) {
        set((s) => ({ tabs: [...s.tabs, ...added], activeId: added[0], panel: null }));
        // Ask the browser not to evict stored scores under storage pressure.
        navigator.storage?.persist?.().catch(() => {});
      }
    },
  };
};
