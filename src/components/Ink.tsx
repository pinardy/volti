import { memo } from 'react';
import { hasPressure, inkOutline, pathD, polygonD, polylineD } from '../geometry';
import { STAMP_BY_KIND, stampFontCss, stampStrokeWidth } from '../stamps';
import type { Item } from '../types';

/** One marking, drawn in page points. */
export const ItemView = memo(function ItemView({ item }: { item: Item }) {
  if (item.type === 'stroke') {
    if (hasPressure(item)) return <path d={polygonD(inkOutline(item.points, item.pressure!, item.width))} fill={item.color} />;
    const d = item.straight ? polylineD(item.points) : pathD(item.points);
    return <path d={d} fill="none" stroke={item.color} strokeWidth={item.width} strokeLinecap="round" strokeLinejoin="round" />;
  }
  if (item.type === 'image') {
    return <image href={item.src} x={item.x} y={item.y} width={item.w} height={item.h} preserveAspectRatio="none" />;
  }
  if (item.type === 'text') {
    return (
      <text x={item.x} y={item.y} fontSize={item.size} fill={item.color} fontFamily="Helvetica, Arial, sans-serif">
        {item.text}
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
