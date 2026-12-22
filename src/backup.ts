import { strFromU8, strToU8, unzipSync, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { checkItems, checkList, checkRecord, checkScore, checkSetlist, isFields, leftOut } from './check';
import { forgetCover } from './covers';
import * as db from './db';
import { saveFile } from './files';
import { forgetDoc } from './pdf';
import type { CustomStamp, Item, Score, Setlist } from './types';

/** The newest kind of backup this version can read in full. */
const VERSION = 1;

interface Manifest {
  app: 'volti';
  version: typeof VERSION;
  createdAt: string;
  scores: Score[];
  setlists: Setlist[];
  annotations: { scoreId: string; page: number; items: Item[] }[];
  settings?: unknown;
  customStamps?: CustomStamp[];
  /** Every folder by name, the empty ones included. */
  folders?: string[];
  /** The pen as it was left: tool, colours and sizes. */
  pen?: Record<string, unknown>;
}

/**
 * Everything in the library — scores, markings, setlists, folders and settings — as one zip file.
 *
 * The zip is built a piece at a time: each PDF is read, added and let go before the next, and
 * the pieces go straight into the file. Building it all in one go held every PDF twice over,
 * which a big library on a tablet can run out of memory doing.
 */
export async function backUpLibrary(): Promise<{ count: number; saved: boolean }> {
  const [scores, setlists, settings, customStamps, folders, pen] = await Promise.all([
    db.getScores(),
    db.getSetlists(),
    db.getValue('settings'),
    db.getValue<CustomStamp[]>('customStamps'),
    db.getValue<string[]>('folders'),
    db.getValue<Record<string, unknown>>('pen'),
  ]);
  const parts: Uint8Array[] = [];
  let failure: Error | null = null;
  const zip = new Zip((error, chunk) => {
    if (error) failure = error;
    else parts.push(chunk);
  });

  const annotations: Manifest['annotations'] = [];
  for (const score of scores) {
    const file = await db.getFile(score.id);
    // PDFs are already compressed, so store them as they are.
    if (file) {
      const entry = new ZipPassThrough(`scores/${score.id}.pdf`);
      zip.add(entry);
      entry.push(new Uint8Array(file), true);
    }
    annotations.push(...(await db.getAllItems(score.id)));
    if (failure) throw failure;
  }
  const manifest: Manifest = { app: 'volti', version: VERSION, createdAt: new Date().toISOString(), scores, setlists, annotations, settings, customStamps, folders, pen };
  const entry = new ZipDeflate('volti.json', { level: 6 });
  zip.add(entry);
  entry.push(strToU8(JSON.stringify(manifest)), true);
  zip.end();
  if (failure) throw failure;

  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const saved = await saveFile(new Blob(parts as BlobPart[], { type: 'application/zip' }), `Volti backup ${stamp}.zip`);
  return { count: scores.length, saved };
}

export interface RestoreResult {
  added: number;
  /** Scores already here that were replaced with the backup's copy. */
  replaced: string[];
  /** Scores already here that were left as they were. */
  skipped: number;
  setlists: number;
  /** The backup's pen, when this device has none of its own yet. */
  pen: Record<string, unknown> | null;
  /** What could not be restored and why, to add to the message. Empty when everything came across. */
  notes: string;
}

/** What to do with scores that are in the backup and already in this library. */
export type RestoreMode = 'keep' | 'replace';

export interface OpenedBackup {
  /** How many scores the backup holds. */
  total: number;
  /** How many of those are already in this library. */
  overlap: number;
  restore(mode: RestoreMode): Promise<RestoreResult>;
}

/** Take one file out of the zip, without unpacking the rest. */
const entry = (data: Uint8Array, name: string) => unzipSync(data, { filter: (f) => f.name === name })[name];

/** The start of every zip file. */
const isZip = (data: Uint8Array) => data[0] === 0x50 && data[1] === 0x4b;

/** Read a backup file, to see what is in it before restoring it. */
export async function openBackup(file: File): Promise<OpenedBackup> {
  const DAMAGED = 'This backup is incomplete or damaged. It may not have been copied over completely: copy it to this device again, or use another backup.';
  const data = new Uint8Array(await file.arrayBuffer());
  let raw: Uint8Array | undefined;
  try {
    raw = entry(data, 'volti.json');
  } catch {
    // The list of what is in a zip is at its end, so one that was cut short cannot be read at all.
    throw new Error(isZip(data) ? DAMAGED : 'This file is not a Volti backup.');
  }
  if (!raw) throw new Error('This file is not a Volti backup.');
  let manifest: unknown;
  try {
    manifest = JSON.parse(strFromU8(raw));
  } catch {
    throw new Error(DAMAGED);
  }
  if (!isFields(manifest) || manifest.app !== 'volti') throw new Error('This file is not a Volti backup.');
  const newer = typeof manifest.version === 'number' && manifest.version > VERSION;
  if (!Array.isArray(manifest.scores)) throw new Error(newer ? 'This backup was made with a newer version of Volti and cannot be read by this one. Update Volti, then restore it again.' : DAMAGED);
  const contents = { ...manifest, scores: manifest.scores, newer };
  const here = new Map((await db.getScores()).map((s) => [s.id, s]));
  const scores = checkList(contents.scores, checkScore).good;
  return {
    total: scores.length,
    overlap: scores.filter((s) => here.has(s.id)).length,
    restore: (mode) => restore(contents, data, here, mode),
  };
}

/** A manifest as it came out of the file: nothing in it is certain but that it lists scores. */
type Contents = { [K in keyof Manifest]?: unknown } & { scores: unknown[]; newer: boolean };

const isFull = (error: unknown) => error instanceof DOMException && error.name === 'QuotaExceededError';

/**
 * Add the scores in a backup to this library. A score that is already here is left as it is,
 * or with `replace` swapped for the backup's copy: its pages, markings, bookmarks and settings.
 * A score that cannot be restored is left out, and told about, without holding up the others.
 */
async function restore(manifest: Contents, data: Uint8Array, here: Map<string, Score>, mode: RestoreMode): Promise<RestoreResult> {
  const result: RestoreResult = { added: 0, replaced: [], skipped: 0, setlists: 0, pen: null, notes: '' };
  const present = new Set(here.keys());
  const failed: string[] = [];
  let damaged = 0;
  let full = false;
  const annotations: unknown[] = Array.isArray(manifest.annotations) ? manifest.annotations : [];
  for (const saved of manifest.scores) {
    const score = checkScore(saved);
    if (!score) {
      failed.push(isFields(saved) && typeof saved.name === 'string' && saved.name ? saved.name : 'Untitled');
      continue;
    }
    const local = here.get(score.id);
    if (local && mode === 'keep') {
      result.skipped++;
      continue;
    }
    try {
      const pdf = entry(data, `scores/${score.id}.pdf`);
      if (!pdf?.length) throw new Error('No PDF');
      const pages = checkList(
        annotations.filter((x) => isFields(x) && x.scoreId === score.id),
        (x) => checkRecord(x, score.pageCount),
      );
      // Kinds of markings this version does not know are kept with the score, for when it is opened in one that does.
      const records = pages.good.map((r) => ({ page: r.page, items: [...r.items, ...r.newer] }));
      // A new revision when replacing, so pictures of the old pages are not reused.
      await db.replaceScores([{ score: local ? { ...score, rev: Math.max(score.rev ?? 0, local.rev ?? 0) + 1 } : score, file: pdf.slice().buffer, records }]);
      damaged += pages.bad + pages.good.reduce((sum, r) => sum + r.bad, 0);
      if (local) {
        forgetDoc(score.id);
        forgetCover(score.id);
        result.replaced.push(score.id);
      } else {
        present.add(score.id);
        result.added++;
      }
    } catch (error) {
      full ||= isFull(error);
      failed.push(score.name);
    }
  }
  try {
    await restoreRest(manifest, present, result);
  } catch (error) {
    // The scores are in by now, so say what happened to them all the same.
    full ||= isFull(error);
    result.notes += ' Some setlists, stamps or folders could not be restored.';
  }
  navigator.storage?.persist?.().catch(() => {});

  if (failed.length) {
    const names = failed.slice(0, 3).map((name) => `“${name}”`).join(', ') + (failed.length > 3 ? ` and ${failed.length - 3} more` : '');
    result.notes += ` Not restored: ${names}.${full ? '' : ` ${failed.length === 1 ? 'It is' : 'They are'} damaged or incomplete in this backup.`}`;
  }
  if (full) result.notes += ' There is no storage left on this device.';
  if (manifest.newer) result.notes += ' The backup was made with a newer version of Volti, so some of it may not show until this one is updated.';
  result.notes += leftOut(damaged, 0);
  return result;
}

const isText = (v: unknown) => (typeof v === 'string' && v ? v : null);

/** A stamp you made, unless any part of it is damaged. */
function checkStamp(data: unknown): CustomStamp | null {
  if (!isFields(data) || !isText(data.id)) return null;
  const { items, newer, bad } = checkItems(data.items);
  return items.length && !newer.length && !bad ? { id: data.id as string, name: isText(data.name) ?? 'My stamp', items } : null;
}

/** What a backup holds besides scores: setlists, stamps, folders and the pen. */
async function restoreRest(manifest: Contents, present: Set<string>, result: RestoreResult) {
  const lists = new Set((await db.getSetlists()).map((s) => s.id));
  for (const setlist of checkList(manifest.setlists, checkSetlist).good) {
    if (lists.has(setlist.id)) continue;
    await db.putSetlist({ ...setlist, scoreIds: setlist.scoreIds.filter((id) => present.has(id)) });
    result.setlists++;
  }
  // Stamps you made that this device does not have yet.
  const stamps = (await db.getValue<CustomStamp[]>('customStamps')) ?? [];
  const missing = checkList(manifest.customStamps, checkStamp).good.filter((c) => !stamps.some((x) => x.id === c.id));
  if (missing.length) await db.setValue('customStamps', [...stamps, ...missing]);
  // Folders join the ones here, empty ones included.
  const named = checkList(manifest.folders, isText).good;
  if (named.length) {
    const folders = (await db.getValue<string[]>('folders')) ?? [];
    await db.setValue('folders', [...new Set([...folders, ...named])]);
  }
  // The pen comes across only to a device that has not set one up yet, such as a new tablet.
  if (isFields(manifest.pen) && !(await db.getValue('pen'))) {
    await db.setValue('pen', manifest.pen);
    result.pen = manifest.pen;
  }
}
