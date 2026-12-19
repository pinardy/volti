import { strFromU8, strToU8, unzipSync, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { forgetCover } from './covers';
import * as db from './db';
import { saveFile } from './files';
import { forgetDoc } from './pdf';
import type { CustomStamp, Item, Score, Setlist } from './types';

interface Manifest {
  app: 'volti';
  version: 1;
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
  const manifest: Manifest = { app: 'volti', version: 1, createdAt: new Date().toISOString(), scores, setlists, annotations, settings, customStamps, folders, pen };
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

/** Read a backup file, to see what is in it before restoring it. */
export async function openBackup(file: File): Promise<OpenedBackup> {
  let data: Uint8Array;
  let raw: Uint8Array | undefined;
  try {
    data = new Uint8Array(await file.arrayBuffer());
    raw = entry(data, 'volti.json');
  } catch {
    throw new Error('This file is not a Volti backup.');
  }
  if (!raw) throw new Error('This file is not a Volti backup.');
  const manifest = JSON.parse(strFromU8(raw)) as Manifest;
  if (manifest.app !== 'volti' || !Array.isArray(manifest.scores)) throw new Error('This file is not a Volti backup.');
  const here = new Map((await db.getScores()).map((s) => [s.id, s]));
  return {
    total: manifest.scores.length,
    overlap: manifest.scores.filter((s) => here.has(s.id)).length,
    restore: (mode) => restore(manifest, data, here, mode),
  };
}

/**
 * Add the scores in a backup to this library. A score that is already here is left as it is,
 * or with `replace` swapped for the backup's copy: its pages, markings, bookmarks and settings.
 */
async function restore(manifest: Manifest, data: Uint8Array, here: Map<string, Score>, mode: RestoreMode): Promise<RestoreResult> {
  const result: RestoreResult = { added: 0, replaced: [], skipped: 0, setlists: 0, pen: null };
  const present = new Set(here.keys());
  for (const score of manifest.scores) {
    const local = here.get(score.id);
    if (local && mode === 'keep') {
      result.skipped++;
      continue;
    }
    const pdf = entry(data, `scores/${score.id}.pdf`);
    if (!pdf) continue;
    const markings = manifest.annotations.filter((x) => x.scoreId === score.id);
    await db.putFile(score.id, pdf.slice().buffer);
    if (local) {
      // A new revision, so pictures of the old pages are not reused.
      await db.putScore({ ...score, rev: Math.max(score.rev ?? 0, local.rev ?? 0) + 1 });
      await db.replaceAllItems(score.id, markings);
      forgetDoc(score.id);
      forgetCover(score.id);
      result.replaced.push(score.id);
    } else {
      await db.putScore(score);
      for (const a of markings) await db.putItems(score.id, a.page, a.items);
      present.add(score.id);
      result.added++;
    }
  }
  const lists = new Set((await db.getSetlists()).map((s) => s.id));
  for (const setlist of manifest.setlists ?? []) {
    if (lists.has(setlist.id)) continue;
    await db.putSetlist({ ...setlist, scoreIds: setlist.scoreIds.filter((id) => present.has(id)) });
    result.setlists++;
  }
  // Stamps you made that this device does not have yet.
  const stamps = (await db.getValue<CustomStamp[]>('customStamps')) ?? [];
  const missing = (manifest.customStamps ?? []).filter((c) => !stamps.some((x) => x.id === c.id));
  if (missing.length) await db.setValue('customStamps', [...stamps, ...missing]);
  // Folders join the ones here, empty ones included.
  if (manifest.folders?.length) {
    const folders = (await db.getValue<string[]>('folders')) ?? [];
    await db.setValue('folders', [...new Set([...folders, ...manifest.folders])]);
  }
  // The pen comes across only to a device that has not set one up yet, such as a new tablet.
  if (manifest.pen && !(await db.getValue('pen'))) {
    await db.setValue('pen', manifest.pen);
    result.pen = manifest.pen;
  }
  navigator.storage?.persist?.().catch(() => {});
  return result;
}
