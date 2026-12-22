import type { RefObject } from 'react';
import type { Live, Overlay } from './context';

/** The stroke being drawn. Between renders its path is written straight to the element, through `pathRef`. */
export function LiveStroke({ live, pathRef }: { live: Live; pathRef: RefObject<SVGPathElement | null> }) {
  return live.filled ? (
    <path ref={pathRef} d={live.d} fill={live.color} opacity={live.opacity} />
  ) : (
    <path ref={pathRef} d={live.d} fill="none" stroke={live.color} strokeWidth={live.width} opacity={live.opacity} strokeLinecap="round" strokeLinejoin="round" />
  );
}

/** The shape, lasso or box being drawn. */
export function DragOverlay({ overlay }: { overlay: Overlay }) {
  if (overlay.kind === 'shape') return <path d={overlay.d} fill="none" stroke={overlay.color} strokeWidth={overlay.width} opacity={overlay.opacity} strokeLinecap="round" strokeLinejoin="round" />;
  return <path d={overlay.d} className={`marquee marquee-${overlay.kind}`} />;
}
