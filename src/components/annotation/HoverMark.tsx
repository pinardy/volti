import { ownStamp, ownStampScale, placeStamp } from '../../ownStamps';
import { ERASER_RADII, HIGHLIGHT_WIDTHS, NOTE_SIZE, PEN_WIDTHS, STAMP_SIZES, WHITEOUT_WIDTHS, useStore } from '../../store';
import { startingTempo } from '../../tempo';
import { scaleTempo } from '../../types';
import { ItemView } from '../Ink';

/** What the tool in hand would leave on the page, drawn around (0, 0): a dot as wide as the line, the stamp itself, or the eraser's reach. */
export function HoverMark({ markScale }: { markScale: number }) {
  const tool = useStore((s) => (s.penErasing ? 'eraser' : s.tool));
  const sizes = useStore((s) => s.sizes);
  const opacities = useStore((s) => s.opacities);
  const inkColor = useStore((s) => s.inkColor);
  const highlightColor = useStore((s) => s.highlightColor);
  const stampKind = useStore((s) => s.stampKind);
  const customStamps = useStore((s) => s.customStamps);
  const part = useStore((s) => s.eraserMode === 'part');
  const tempo = useStore((s) => startingTempo(s.activeId ? s.scores[s.activeId] : undefined));
  if (tool === 'pen' || tool === 'shape') return <circle r={PEN_WIDTHS[sizes[tool]] / 2} fill={inkColor} opacity={opacities[tool]} />;
  if (tool === 'highlighter') return <circle r={HIGHLIGHT_WIDTHS[sizes.highlighter] / 2} fill={highlightColor} opacity={0.55 * opacities.highlighter} />;
  // Ringed, as a dot the colour of the paper would not show.
  if (tool === 'whiteout') return <circle className="whiteout-reach" r={WHITEOUT_WIDTHS[sizes.whiteout] / 2} />;
  if (tool === 'eraser') return <circle className="eraser-reach" r={ERASER_RADII[sizes.eraser] * (part ? 2 / 3 : 1)} />;
  if (tool === 'note') return <g opacity={0.6}><ItemView item={{ id: 'hover', type: 'note', x: 0, y: 0, size: NOTE_SIZE * markScale, text: '' }} /></g>;
  if (tool === 'tempo') return <g opacity={0.5}><ItemView item={scaleTempo({ id: 'hover', type: 'tempo', x: 0, y: 0, bpm: tempo, color: inkColor }, markScale)} /></g>;
  if (tool !== 'stamp') return null;
  const size = STAMP_SIZES[sizes.stamp] * markScale;
  const own = ownStamp(customStamps, stampKind);
  return (
    <g opacity={0.5}>
      {own ? (
        // A stamp of your own, as it would go down.
        placeStamp(own, 0, 0, ownStampScale(sizes.stamp) * markScale, () => 'hover').map((item, n) => <ItemView key={n} item={item} />)
      ) : (
        <ItemView item={{ id: 'hover', type: 'stamp', kind: stampKind, x: 0, y: 0, size, color: inkColor }} />
      )}
    </g>
  );
}
