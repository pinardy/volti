import { typed } from '../../forms';
import { unionBounds, type Box } from '../../geometry';
import { moveItem, useStore } from '../../store';
import { uid, type Item } from '../../types';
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

/** What can be done with the selection, above it or, near the top of the page, below. */
export function SelectionActions({ box, pt, onName }: { box: Box; pt: PageSize; onName: () => void }) {
  return (
    <div
      className={`sel-actions${box.y0 < 60 ? ' sel-actions-below' : ''}`}
      style={{
        left: `${(Math.min(Math.max((box.x0 + box.x1) / 2, 90), pt.w - 90) / pt.w) * 100}%`,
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
      <button onClick={onName}>
        <Icon name="stamp" size={18} />
        Save as stamp
      </button>
      <button onClick={() => useStore.getState().deleteSelection()}>
        <Icon name="trash" size={18} />
        Delete
      </button>
    </div>
  );
}

/** Asks for a name, and saves the markings with these ids as a stamp. */
export function StampNamer({ box, pt, items, ids, onClose }: { box: Box; pt: PageSize; items: Item[]; ids: string[]; onClose: () => void }) {
  return (
    <form
      className="stamp-namer"
      style={{ left: `${(Math.min(Math.max((box.x0 + box.x1) / 2, 120), pt.w - 120) / pt.w) * 100}%`, top: `${((box.y1 + pad) / pt.h) * 100}%` }}
      onPointerDown={stopPress}
      onPointerUp={stopPress}
      onSubmit={(e) => {
        e.preventDefault();
        const name = typed(e.currentTarget, 'name');
        const chosen = items.filter((i) => ids.includes(i.id));
        const b = unionBounds(chosen)!;
        const cx = (b.x0 + b.x1) / 2;
        const cy = (b.y0 + b.y1) / 2;
        // Store the drawing centred on (0, 0) at the medium stamp size, without its layer.
        useStore.getState().saveCustomStamp(
          name,
          chosen.map((i) => {
            const moved = moveItem(i, -cx, -cy);
            delete moved.layer;
            return { ...moved, id: uid() };
          }),
        );
        onClose();
      }}
    >
      <input name="name" autoFocus placeholder="Stamp name, for example Breath" aria-label="Stamp name" onKeyDown={(e) => e.stopPropagation()} />
      <button className="btn btn-primary" type="submit">
        Save
      </button>
      <button className="btn" type="button" onClick={onClose}>
        Cancel
      </button>
    </form>
  );
}
