import { useSyncExternalStore } from 'react';
import { useStore } from './store';

const dark = matchMedia('(prefers-color-scheme: dark)');
const watch = (changed: () => void) => {
  dark.addEventListener('change', changed);
  return () => dark.removeEventListener('change', changed);
};

/** The page colour to show: the one chosen, with Auto worked out from the device's dark mode. */
export function usePaper(): 'white' | 'sepia' | 'night' {
  const paper = useStore((s) => s.settings.paper);
  const isDark = useSyncExternalStore(watch, () => dark.matches);
  return paper === 'auto' ? (isDark ? 'night' : 'white') : paper;
}
