import type { RefObject } from 'react';
import type { Live, Overlay } from './context';

/**
 * The stroke being drawn. Between renders its path is written straight to the element, through `pathRef`.
 * With an `id` only the path itself is kept here, for a layer that draws it more than once (white-out, with its outline).
 */
export function LiveStroke({ live, pathRef, id }: { live: Live; pathRef: RefObject<SVGPathElement | null>; id?: string }) {
  if (id) {
    return (
      <defs>
        <path ref={pathRef} id={id} d={live.d} />
      </defs>
    );
  }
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
