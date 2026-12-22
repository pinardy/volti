import { useEffect } from 'react';
import { create } from 'zustand';
import * as db from './db';
import { cardFor, isAppleTouch, type Keeping } from './kept';
import { recallSample, useSample } from './sample';
import { useStore } from './store';

/** Chrome's offer to install, which is not in TypeScript's library. */
interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

const runsAsApp = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || !!(navigator as { standalone?: boolean }).standalone;

export const useKeeping = create<Keeping & { offer: InstallPrompt | null }>(() => ({
  // Now, while starting: a tab that is shown full screen later on looks like an app too.
  installed: runsAsApp(),
  apple: isAppleTouch(navigator),
  offer: null,
  persisted: null,
  dismissed: true,
}));

// Comes once, early, so this cannot wait for the card to be on screen.
window.addEventListener('beforeinstallprompt', (e) => {
  // The card makes the offer instead of a bar over the music.
  e.preventDefault();
  useKeeping.setState({ offer: e as InstallPrompt });
});
window.addEventListener('appinstalled', () => {
  useKeeping.setState({ offer: null });
  void askToKeep();
});

/** Ask for storage that is not cleared, and note the answer. */
async function askToKeep() {
  const persisted = await navigator.storage?.persist?.().catch(() => false);
  useKeeping.setState({ persisted: !!persisted });
}

/** Find out whether the browser has promised to keep the library. */
export async function checkKept() {
  const persisted = await navigator.storage?.persisted?.().catch(() => false);
  // An app may have been refused back when it was still a page in the browser.
  if (!persisted && useKeeping.getState().installed) await askToKeep();
  else useKeeping.setState({ persisted: !!persisted });
}

export async function install() {
  const { offer } = useKeeping.getState();
  if (!offer) return;
  // An offer can be used once. After a refusal the browser may come with another.
  useKeeping.setState({ offer: null });
  await offer.prompt();
}

export function dismissCard() {
  useKeeping.setState({ dismissed: true });
  // If this fails, the card comes back the next time.
  void db.setValue('installCardSeen', true).catch(() => {});
}

/** The card to show now, if any. */
export function useInstallCard() {
  const keeping = useKeeping();
  const sample = useSample((s) => s.id);
  const own = useStore((s) => Object.keys(s.scores).filter((id) => id !== sample).length);
  useEffect(() => {
    void (async () => {
      await recallSample();
      if (!(await db.getValue<boolean>('installCardSeen'))) useKeeping.setState({ dismissed: false });
    })().catch(() => {});
  }, []);
  return cardFor(keeping, own);
}
