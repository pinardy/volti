import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import * as db from './db';
import { saveFile } from './files';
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
}

/** Everything in the library — scores, markings, setlists and settings — as one zip file. */
export async function backUpLibrary(): Promise<{ count: number; saved: boolean }> {
  const [scores, setlists, settings, customStamps] = await Promise.all([db.getScores(), db.getSetlists(), db.getValue('settings'), db.getValue<CustomStamp[]>('customStamps')]);
  const files: Zippable = {};
  const annotations: Manifest['annotations'] = [];
  for (const score of scores) {
    const file = await db.getFile(score.id);
    // PDFs are already compressed, so store them as they are.
    if (file) files[`scores/${score.id}.pdf`] = [new Uint8Array(file), { level: 0 }];
    annotations.push(...(await db.getAllItems(score.id)));
  }
  const manifest: Manifest = { app: 'volti', version: 1, createdAt: new Date().toISOString(), scores, setlists, annotations, settings, customStamps };
  files['volti.json'] = strToU8(JSON.stringify(manifest));
  const zip = zipSync(files);
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const saved = await saveFile(new Blob([zip as BlobPart], { type: 'application/zip' }), `Volti backup ${stamp}.zip`);
  return { count: scores.length, saved };
}

export interface RestoreResult {
  added: number;
  skipped: number;
  setlists: number;
}

/**
 * Add the scores in a backup to this library. Scores that are already here
 * (same score, from an earlier backup or this device) are left exactly as they are.
 */
export async function restoreLibrary(file: File): Promise<RestoreResult> {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
  } catch {
    throw new Error('This file is not a Volti backup.');
  }
  const raw = entries['volti.json'];
  if (!raw) throw new Error('This file is not a Volti backup.');
  const manifest = JSON.parse(strFromU8(raw)) as Manifest;
  if (manifest.app !== 'volti' || !Array.isArray(manifest.scores)) throw new Error('This file is not a Volti backup.');

  const existing = new Set((await db.getScores()).map((s) => s.id));
  const result: RestoreResult = { added: 0, skipped: 0, setlists: 0 };
  for (const score of manifest.scores) {
    if (existing.has(score.id)) {
      result.skipped++;
      continue;
    }
    const pdf = entries[`scores/${score.id}.pdf`];
    if (!pdf) continue;
    await db.putFile(score.id, pdf.slice().buffer);
    await db.putScore(score);
    for (const a of manifest.annotations.filter((x) => x.scoreId === score.id)) await db.putItems(score.id, a.page, a.items);
    existing.add(score.id);
    result.added++;
  }
  const lists = new Set((await db.getSetlists()).map((s) => s.id));
  for (const setlist of manifest.setlists ?? []) {
    if (lists.has(setlist.id)) continue;
    await db.putSetlist({ ...setlist, scoreIds: setlist.scoreIds.filter((id) => existing.has(id)) });
    result.setlists++;
  }
  // Stamps you made that this device does not have yet.
  const stamps = (await db.getValue<CustomStamp[]>('customStamps')) ?? [];
  const missing = (manifest.customStamps ?? []).filter((c) => !stamps.some((x) => x.id === c.id));
  if (missing.length) await db.setValue('customStamps', [...stamps, ...missing]);
  navigator.storage?.persist?.().catch(() => {});
  return result;
}
