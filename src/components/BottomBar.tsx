import { useEffect, useRef, useState } from 'react';
import { usePaper } from '../paper';
import { orderOf, timeName, timeThrough } from '../playOrder';
import { useStore } from '../store';
import { Icon } from './Icon';
import { Slider } from './Slider';
import { cachedThumbnail, thumbnail } from './Panels';

/** A small picture of the page under the finger while the page slider is dragged. */
function ScrubPreview({ scoreId, page, count }: { scoreId: string; page: number; count: number }) {
  const rev = useStore((s) => s.scores[scoreId]?.rev ?? 0);
  const cleanUp = useStore((s) => !!s.scores[scoreId]?.cleanUp);
  const paper = usePaper();
  const [src, setSrc] = useState(() => cachedThumbnail(scoreId, page, rev) ?? '');

  useEffect(() => {
    const hit = cachedThumbnail(scoreId, page, rev);
    if (hit) {
      setSrc(hit);
      return;
    }
    // Keep the last picture up while racing past pages; draw only where the finger rests.
    let live = true;
    const timer = setTimeout(() => {
      void thumbnail(scoreId, page, rev)
        .then((url) => live && setSrc(url))
        .catch(() => {});
    }, 70);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [scoreId, page, rev, cleanUp]);

  // Follow the slider thumb, kept inside the bar at both ends.
  const fraction = count > 1 ? (page - 1) / (count - 1) : 0;
  const left = `clamp(66px, calc(${fraction} * (100% - 20px) + 10px), calc(100% - 66px))`;

  return (
    <div className={`scrub-preview paper-${paper}`} style={{ left }} aria-hidden="true">
      <span className="scrub-page">{src && <img src={src} alt="" />}</span>
      <span>{page}</span>
    </div>
  );
}

const LOCK_HOLD_MS = 700;

/**
 * Performance lock in one gesture: press and hold, so a finger that lands here while reaching
 * for a page turn locks nothing. A plain tap only says how.
 *
 * Deliberately not an `.icon-btn`: those answer a press and hold with their name instead.
 */
function LockButton() {
  const [holding, setHolding] = useState(false);
  const timer = useRef(0);
  // The press that locked must not also count as a tap.
  const locked = useRef(false);
  const start = () => {
    locked.current = false;
    setHolding(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      locked.current = true;
      setHolding(false);
      useStore.getState().setLocked(true);
    }, LOCK_HOLD_MS);
  };
  const cancel = () => {
    setHolding(false);
    window.clearTimeout(timer.current);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button
      className={`lock-btn${holding ? ' is-holding' : ''}`}
      aria-label="Performance lock. Press and hold to lock."
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => e.key === 'Enter' && !e.repeat && start()}
      onKeyUp={(e) => e.key === 'Enter' && cancel()}
      onClick={() => {
        if (!locked.current) useStore.getState().showToast('Press and hold the lock to lock the screen for a performance.');
      }}
    >
      <svg viewBox="0 0 48 48" aria-hidden="true" className="lock-ring">
        <circle cx="24" cy="24" r="21" />
      </svg>
      <Icon name="lock" size={20} />
    </button>
  );
}

export function BottomBar() {
  const scoreId = useStore((s) => s.activeId);
  const score = useStore((s) => (s.activeId ? s.scores[s.activeId] : null));
  const position = useStore((s) => (s.activeId ? s.positions[s.activeId] : null)) ?? { page: 1, half: false };
  const spread = useStore((s) => s.spread);
  const scrolling = useStore((s) => s.settings.layout === 'scroll');
  const { turn, goTo, setPosition } = useStore.getState();
  const [scrub, setScrub] = useState<number | null>(null);
  const dragging = useRef(false);
  const scrubRef = useRef<number | null>(null);

  // A drag can end anywhere on screen, so listen for the release on the window.
  const scrubbing = scrub !== null;
  useEffect(() => {
    if (!scrubbing) return;
    const end = () => {
      dragging.current = false;
      if (scrubRef.current !== null) goTo(scrubRef.current);
      scrubRef.current = null;
      setScrub(null);
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [scrubbing, goTo]);

  if (!score || !scoreId) return null;

  const count = score.pageCount;
  const left = spread ? position.page - ((position.page - 1) % 2) : position.page;
  let label = `${position.page}`;
  if (spread && left + 1 <= count) label = `${left}–${left + 1}`;
  else if (position.half) label = `${position.page}½`;
  // Where a play order brings the page more than once: which time through this is. Not where the pages scroll, in the order of the PDF.
  const order = scrolling ? null : orderOf(score);
  const time = order && timeThrough(order, position, spread, score.cutPages);

  return (
    <footer className="bottombar">
      <button className="icon-btn" aria-label="Previous page" onClick={() => turn(-1, true)}>
        <Icon name="left" />
      </button>
      <div className="page-scrub">
        <Slider
          className="page-slider"
          min={1}
          max={count}
          step={1}
          value={scrub ?? position.page}
          disabled={count < 2}
          aria-label="Page"
          onPointerDown={(e) => {
            dragging.current = true;
            scrubRef.current = Number(e.currentTarget.value);
            setScrub(scrubRef.current);
          }}
          onChange={(e) => {
            const page = Number(e.currentTarget.value);
            // While dragging, only the preview follows; the page turns on release.
            if (dragging.current) {
              scrubRef.current = page;
              setScrub(page);
            } else if (Math.abs(page - position.page) === 1) {
              // An arrow key on the slider goes one page on or back: a page turn, with nothing to come back from.
              setPosition(scoreId, { page, half: false });
            } else goTo(page);
          }}
        />
        {scrub !== null && <ScrubPreview scoreId={scoreId} page={scrub} count={count} />}
      </div>
      <button className={`page-count${time ? ' has-time' : ''}`} data-tip="Show all pages" aria-live="polite" aria-label={`Page ${label} of ${count}${time ? `, ${timeName(time.time)}` : ''}. Show all pages`} onClick={() => useStore.getState().setPanel('overview')}>
        <Icon name="grid" size={16} />
        {label} <span>of {count}</span>
        {time && <small className="page-time">{timeName(time.time)}</small>}
      </button>
      <button className="icon-btn not-narrow" aria-label="Go to a bar or letter" aria-keyshortcuts="G" onClick={() => useStore.getState().setPanel('goto')}>
        <Icon name="goto" size={20} />
      </button>
      <LockButton />
      <button className="icon-btn" aria-label="Next page" onClick={() => turn(1, true)}>
        <Icon name="right" />
      </button>
    </footer>
  );
}
