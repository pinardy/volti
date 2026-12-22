import type { RefObject } from 'react';
import type { Place } from '../../types';
import { Icon } from '../Icon';
import type { PageSize } from './context';
import { stopPress } from './stopPress';

interface Props {
  place: Place;
  pt: PageSize;
  inputRef: RefObject<HTMLInputElement | null>;
  onSave: () => void;
  onCancel: () => void;
  /** Absent for a mark that is not saved yet. */
  onRemove?: () => void;
}

/** The box in which a bar or letter gets its name. */
export function PlaceNamer({ place, pt, inputRef, onSave, onCancel, onRemove }: Props) {
  return (
    <form
      className="stamp-namer place-namer"
      style={{ left: `${(Math.min(Math.max(place.x, 90), pt.w - 90) / pt.w) * 100}%`, top: `${(place.y / pt.h) * 100}%` }}
      onPointerDown={stopPress}
      onPointerUp={stopPress}
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <input
        ref={inputRef}
        autoFocus
        defaultValue={place.label}
        placeholder="C or 112"
        aria-label="Bar number or rehearsal letter"
        autoCapitalize="characters"
        autoComplete="off"
        maxLength={24}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onCancel();
        }}
      />
      <button className="btn btn-primary" type="submit">
        Save
      </button>
      {onRemove && (
        <button className="icon-btn" type="button" aria-label="Remove this mark" onClick={onRemove}>
          <Icon name="trash" size={18} />
        </button>
      )}
    </form>
  );
}
