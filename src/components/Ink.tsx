import { memo } from 'react';
import { TEXT_LINE, hasPressure, inkOutline, pathD, polygonD, polylineD } from '../geometry';
import { STAMP_BY_KIND, stampFontCss, stampStrokeWidth } from '../stamps';
import type { Item, StrokeItem } from '../types';

/**
 * The outline of each stroke, worked out once. A marking is never changed in place (an edit makes
 * a new one), so the outline stays right for as long as the marking exists.
 */
const strokePaths = new WeakMap<StrokeItem, string>();

function strokeD(item: StrokeItem): string {
  let d = strokePaths.get(item);
  if (d === undefined) {
    d = hasPressure(item) ? polygonD(inkOutline(item.points, item.pressure!, item.width)) : item.straight ? polylineD(item.points) : pathD(item.points);
    strokePaths.set(item, d);
  }
  return d;
}

/** Work out the outlines of a page's strokes ahead of time, a few milliseconds at a go, so the page can appear at once when turned to. */
export function warmInk(items: Item[]) {
  let i = 0;
  const step = () => {
    const until = performance.now() + 6;
    for (; i < items.length && performance.now() < until; i++) {
      const item = items[i];
      if (item.type === 'stroke') strokeD(item);
    }
    if (i < items.length) setTimeout(step, 16);
  };
  if (items.length) setTimeout(step, 0);
}

/** One marking, drawn in page points. */
export const ItemView = memo(function ItemView({ item }: { item: Item }) {
  if (item.type === 'stroke') {
    if (hasPressure(item)) return <path d={strokeD(item)} fill={item.color} />;
    return <path d={strokeD(item)} fill="none" stroke={item.color} strokeWidth={item.width} strokeLinecap="round" strokeLinejoin="round" />;
  }
  if (item.type === 'image') {
    return <image href={item.src} x={item.x} y={item.y} width={item.w} height={item.h} preserveAspectRatio="none" />;
  }
  if (item.type === 'text') {
    return (
      <text x={item.x} y={item.y} fontSize={item.size} fill={item.color} fontFamily="Helvetica, Arial, sans-serif">
        {item.text.split('\n').map((line, n) => (
          <tspan key={n} x={item.x} y={item.y + n * item.size * TEXT_LINE}>
            {line}
          </tspan>
        ))}
      </text>
    );
  }
  const def = STAMP_BY_KIND[item.kind];
  if (!def) return null;
  if (def.text) {
    const size = item.size * (def.scale ?? 1);
    return (
      <text x={item.x} y={item.y + size * 0.33} fontSize={size} fill={item.color} textAnchor="middle" style={stampFontCss(def.font)}>
        {def.text}
      </text>
    );
  }
  return (
    <g transform={`translate(${item.x} ${item.y})`} fill="none" stroke={item.color} strokeWidth={stampStrokeWidth(item.size)} strokeLinecap="round" strokeLinejoin="round">
      {def.lines?.map((line, i) => <path key={i} d={polylineD(line, item.size)} />)}
    </g>
  );
});

const isHighlight = (item: Item) => item.type === 'stroke' && item.tool === 'highlighter';

/** Read-only markings for a page, as used by the page overview. */
export function StaticInk({ items, w, h }: { items: Item[]; w: number; h: number }) {
  return (
    <>
      <svg className="ink ink-highlight" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        {items.filter(isHighlight).map((item) => (
          <ItemView key={item.id} item={item} />
        ))}
      </svg>
      <svg className="ink" viewBox={`0 0 ${w} ${h}`} aria-hidden="true" style={{ pointerEvents: 'none' }}>
        {items
          .filter((i) => !isHighlight(i))
          .map((item) => (
            <ItemView key={item.id} item={item} />
          ))}
      </svg>
    </>
  );
}

export { isHighlight };
