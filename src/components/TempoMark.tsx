import { polylineD } from '../geometry';
import { tempoShape } from '../tempo';
import { PAPER_WHITE } from '../tools';
import type { TempoItem } from '../types';

interface Props {
  item: TempoItem;
  /** On the page itself, where it can be tapped: ringed, so that it is told apart from a printed tempo. */
  live?: boolean;
  /** The metronome is playing from it: filled. */
  on?: boolean;
}

/** A tempo mark, drawn in page points: a quarter note, an equals sign and the number. */
export function TempoMark({ item, live = false, on = false }: Props) {
  const shape = tempoShape(item);
  const { box, size } = shape;
  const ink = on ? PAPER_WHITE : item.color;
  return (
    <g className={live ? `tempo-mark${on ? ' is-on' : ''}` : undefined} role={live ? 'button' : undefined} aria-label={live ? `Tempo mark, ${item.bpm} beats a minute` : undefined} aria-pressed={live ? on : undefined}>
      {live && <rect x={box.x0} y={box.y0} width={box.x1 - box.x0} height={box.y1 - box.y0} rx={(box.y1 - box.y0) / 2} fill={on ? item.color : 'none'} stroke={item.color} strokeWidth={size * 0.05} strokeOpacity={on ? 1 : 0.4} />}
      <path d={`${polylineD(shape.head)}Z`} fill={ink} />
      <path d={`${polylineD(shape.stem)}Z`} fill={ink} />
      {/* The number is given the room the layout reckons with, whatever font the device has for it. */}
      <text x={shape.textX} y={shape.baseline} fontSize={size} fill={ink} fontFamily="Helvetica, Arial, sans-serif" textLength={shape.textWidth} lengthAdjust="spacingAndGlyphs">
        {shape.text}
      </text>
    </g>
  );
}
