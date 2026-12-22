import { create } from 'zustand';
import * as db from './db';
import { openReceived } from './openWith';
import { useStore } from './store';

/** The score that comes with Volti, for trying things out (made by scripts/sample). Its file name is its title. */
const SAMPLE = 'A sample for the stand.pdf';

/** Which score in the library is the sample, so it is not taken for music of the user's own. */
export const useSample = create<{ id: string | null }>(() => ({ id: null }));

export async function recallSample() {
  const id = await db.getValue<string>('sampleId');
  if (id) useSample.setState({ id });
}

let opening: Promise<void> | null = null;

/** Open the sample, adding it first unless it is in the library. A second tap meanwhile changes nothing. */
export function openSample() {
  return (opening ??= open().finally(() => (opening = null)));
}

async function open() {
  const { openScore, showToast } = useStore.getState();
  await recallSample();
  const known = useSample.getState().id;
  // By its id as well as its contents, which change when its pages are edited.
  if (known && useStore.getState().scores[known]) return openScore(known);
  let file: File;
  try {
    const response = await fetch('./sample.pdf');
    if (!response.ok) throw new Error(`Status ${response.status}`);
    file = new File([await response.blob()], SAMPLE, { type: 'application/pdf' });
  } catch {
    showToast('The sample could not be fetched. Check the connection and try again.');
    return;
  }
  await openReceived([file]);
  const { activeId, scores } = useStore.getState();
  if (!activeId || scores[activeId]?.bytes !== file.size) return;
  useSample.setState({ id: activeId });
  // Forgetting this only means that the sample counts as the user's own.
  await db.setValue('sampleId', activeId).catch(() => {});
}
