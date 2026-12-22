import { placeName } from '../../places';
import type { Flag, JumpLink, Place } from '../../types';

/** Where to turn: at the first of the bars that are brought forward. */
export function CarryTurn({ at }: { at: { x: number; y: number } }) {
  return (
    <g className="carry-turn" transform={`translate(${at.x} ${at.y < 15 ? at.y + 14 : at.y - 1})`} aria-label="Turn the page here">
      <rect y={-12} width={38} height={12} rx={3} />
      <text x={4} y={-3}>
        Turn
      </text>
      <path d="M27 -6h7M31.5 -8.5l2.5 2.5-2.5 2.5" />
    </g>
  );
}

/** The bars and letters of a page, but for the one being named. */
export function PlaceTags({ places, page, except }: { places: Place[]; page: number; except?: string }) {
  return places.map((p) =>
    p.page === page && p.id !== except ? (
      <g key={p.id} className="place" transform={`translate(${p.x} ${p.y})`} role="button" aria-label={`Rename or remove ${placeName(p.label)}`}>
        <rect x={-7 - p.label.length * 3} y={-9} width={14 + p.label.length * 6} height={18} rx={5} />
        <text y={4} textAnchor="middle">
          {p.label}
        </text>
      </g>
    ) : null,
  );
}

export function FlagMarks({ flags, page }: { flags: Flag[]; page: number }) {
  return flags.map((f) =>
    f.page === page && !f.done ? (
      <g key={f.id} className="flag" transform={`translate(${f.x} ${f.y})`} role="button" aria-label={`Flag${f.text ? `: ${f.text}` : ''}`}>
        <path d="M0 0V-18" className="flag-pole" />
        <path d="M0 -18L12 -13.5L0 -9z" className="flag-cloth" />
      </g>
    ) : null,
  );
}

export function JumpLinks({ links, page }: { links: JumpLink[]; page: number }) {
  const pageLinks = links.filter((link) => link.from.page === page);
  return pageLinks.map((link) => (
    <g key={link.id} className="jump" transform={`translate(${link.from.x} ${link.from.y})`} role="button" aria-label={`Jump to page ${link.to.page}${link.label ? `: ${link.label}` : ''}`}>
      <circle r={16} className="jump-reach" />
      <circle r={9} className="jump-dot" />
      <path d="M-4 2.5a4.5 4.5 0 0 1 4.5-4.5h3.5M1.5-4.5L4.5-2 1.5 0.5" className="jump-arrow" />
      <text x={13} y={3.6} className="jump-label">
        {link.label || `p. ${link.to.page}`}
      </text>
    </g>
  ));
}
