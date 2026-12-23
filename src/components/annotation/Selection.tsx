import type { Box } from '../../geometry';
import { useStore } from '../../store';
import { Icon } from '../Icon';
import type { PageSize } from './context';
import { stopPress } from './stopPress';

const pad = 3;

export function SelectionBox({ box }: { box: Box }) {
  return (
    <g className="sel">
      <rect x={box.x0 - pad} y={box.y0 - pad} width={box.x1 - box.x0 + pad * 2} height={box.y1 - box.y0 + pad * 2} className="sel-box" />
      <circle cx={box.x1} cy={box.y1} r={5} className="sel-handle" />
    </g>
  );
}

/** What can be done with the selection, above it or, near the top of the page, below. `stampable`: something in it can be kept as a stamp. */
export function SelectionActions({ box, pt, stampable }: { box: Box; pt: PageSize; stampable: boolean }) {
  return (
    <div
      className={`sel-actions${box.y0 < 60 ? ' sel-actions-below' : ''}`}
      style={{
        // Over the middle of the selection, as far as the bar then stays on the page. (How far it reaches to each side on a narrow screen is in the styles.)
        left: `clamp(var(--sel-reach), ${(Math.min(Math.max((box.x0 + box.x1) / 2, 90), pt.w - 90) / pt.w) * 100}%, calc(100% - var(--sel-reach)))`,
        top: `${((box.y0 < 60 ? box.y1 + pad : box.y0 - pad) / pt.h) * 100}%`,
      }}
      onPointerDown={stopPress}
      onPointerUp={stopPress}
    >
      <button onClick={() => useStore.getState().copySelection()}>
        <Icon name="copy" size={18} />
        Copy
      </button>
      <button onClick={() => useStore.getState().duplicateSelection()}>
        <Icon name="duplicate" size={18} />
        Duplicate
      </button>
      {stampable && (
        <button onClick={() => useStore.getState().saveCustomStamp()}>
          <Icon name="stamp" size={18} />
          Save as stamp
        </button>
      )}
      <button onClick={() => useStore.getState().deleteSelection()}>
        <Icon name="trash" size={18} />
        Delete
      </button>
    </div>
  );
}
