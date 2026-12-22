import { useEffect, useLayoutEffect } from 'react';
import { useStore } from '../store';
import { useTour } from '../tour';
import { Icon } from './Icon';

/** What else can have the button's corner, and the name its height goes by in the styles. */
const IN_THE_CORNER = [
  ['.palette-wrap.dock-bottom', '--palette-height'],
  ['.tools-card', '--tools-card-height'],
] as const;

/**
 * The palette along the bottom edge (with the options of the tool in hand above it) and the card of
 * the practice tools grow and shrink with what they show. The button sits above them, and a message
 * above the button, so the styles are told how high each stands (see way-back.css).
 */
function useCornerHeights(watching: boolean) {
  const palette = useStore((s) => s.annotating && s.settings.paletteDock === 'bottom');
  const toolsOpen = useStore((s) => s.toolsOpen);
  useLayoutEffect(() => {
    const app = document.querySelector<HTMLElement>('.app');
    if (!watching || !app) return;
    const stops = IN_THE_CORNER.map(([selector, name]) => {
      const el = document.querySelector(selector);
      if (!el) return () => {};
      // Also says so when it is hidden or taken away: its height is then nothing.
      const observer = new ResizeObserver(() => app.style.setProperty(name, `${el.getBoundingClientRect().height}px`));
      observer.observe(el);
      return () => {
        observer.disconnect();
        app.style.removeProperty(name);
      };
    });
    return () => stops.forEach((stop) => stop());
  }, [watching, palette, toolsOpen]);
}

/** After a jump: a small button that leads back to where the reader was. When there is one is in wayBack.ts. */
export function WayBack() {
  const way = useStore((s) => s.wayBack);
  const touring = useTour((s) => !!s.step);
  // The tour asks for jumps of its own and says what comes next. Nothing of them is left for when it ends.
  useEffect(() => {
    if (touring && way) useStore.getState().dropWayBack();
  }, [touring, way]);
  const shown = !!way && !touring;
  useCornerHeights(shown);
  if (!shown) return null;
  return (
    <button className="way-back" onClick={() => useStore.getState().goBack()}>
      <Icon name="back" size={18} />
      Back to page {way.from.page}
    </button>
  );
}
