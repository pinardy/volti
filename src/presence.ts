import { useEffect, useState } from 'react';

/**
 * Keeps something on screen for a moment after it closes, so it can animate
 * out. `closing` is true during that moment; add the `is-closing` class then.
 */
export function usePresence(open: boolean, ms = 180) {
  const [lingering, setLingering] = useState(open);
  if (open && !lingering) setLingering(true);
  useEffect(() => {
    if (open) return;
    const timer = setTimeout(() => setLingering(false), ms);
    return () => clearTimeout(timer);
  }, [open, ms]);
  return { mounted: open || lingering, closing: !open && lingering };
}
