import { useEffect, useRef, useState } from 'react';
import { usePaper } from '../paper';
import { orderOf, timeName, timeThrough } from '../playOrder';
import { along, pageAt, THUMB, wordsAt, xOfPage } from '../pieceMap';
import { useStore } from '../store';
import { Icon } from './Icon';
import { SliderMap, usePieceMap } from './SliderMap';
import { Slider } from './Slider';
import { cachedThumbnail, thumbnail } from './Panels';

/** A small picture of the page under the finger while the page slider is dragged, with what is marked there in `words`. */
function ScrubPreview({ scoreId, page, count, words }: { scoreId: string; page: number; count: number; words: string[] }) {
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
      {/* Short words stay together on a line, such as "letter C" and "2 flags". */}
      {words.length > 0 && <span className="scrub-words">{words.map((w) => (w.length > 16 ? w : w.replaceAll(' ', '\u00a0'))).join('\u00a0· ')}</span>}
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
  const scrubRef = useRef<number | null>(null);
  const map = usePieceMap(scoreId);
  /** The drag in hand: which finger, where the slider is on screen, and how far from the middle of the thumb it was taken hold of. */
  const drag = useRef<{ pointer: number; left: number; width: number; grab: number } | null>(null);
  /** The thumb was taken hold of where it stands on a letter: the tap that ends that press is not for the letter. */
  const tookThumb = useRef(false);

  // A drag can leave the bar and end anywhere on screen, so follow it and listen for the release on the window.
  const scrubbing = scrub !== null;
  useEffect(() => {
    if (!scrubbing) return;
    const move = (e: PointerEvent) => {
      const held = drag.current;
      if (!held || !map || e.pointerId !== held.pointer) return;
      // The page is worked out from where the finger is, so that a page with a letter can catch it from a little further (see pageAt).
      const page = pageAt(e.clientX - held.left - held.grab, held.width, map.count, map.letterPages);
      if (page === scrubRef.current) return;
      scrubRef.current = page;
      setScrub(page);
    };
    const end = () => {
      drag.current = null;
      if (scrubRef.current !== null) goTo(scrubRef.current);
      scrubRef.current = null;
      setScrub(null);
      // The press left the keyboard with the slider, where Page Down, as a pedal may send it, goes several pages on. The keys are the page's again.
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused.closest('.page-scrub')) focused.blur();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [scrubbing, goTo, map]);

  /** The page the slider shows: the one under the finger while it is dragged. */
  const shown = scrub ?? position.page;
  const words = score ? wordsAt(score, shown) : [];
  const startScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    const slider = e.currentTarget.querySelector<HTMLInputElement>('.page-slider');
    if (!slider || slider.disabled || !map || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const box = slider.getBoundingClientRect();
    const x = e.clientX - box.left;
    const thumb = xOfPage(position.page, map.count, box.width);
    const onThumb = Math.abs(x - thumb) <= THUMB / 2 && Math.abs(e.clientY - box.top - box.height / 2) <= THUMB / 2;
    // A letter is tapped to go to it. Where the thumb stands on a letter, though, it is the thumb that is taken hold of.
    const onLetter = !!(e.target as Element).closest('.map-letter');
    tookThumb.current = onLetter && onThumb;
    if (onLetter && !onThumb) return;
    // Taken by its thumb, the slider stays where it is until the finger moves. Pressed anywhere else, the thumb comes to the finger.
    drag.current = { pointer: e.pointerId, left: box.left, width: box.width, grab: onThumb ? x - thumb : 0 };
    scrubRef.current = pageAt(x - drag.current.grab, box.width, map.count, map.letterPages);
    setScrub(scrubRef.current);
  };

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
      <div
        className="page-scrub"
        style={{ '--fill': `${along(shown, count) * 100}%` } as React.CSSProperties}
        onPointerDown={startScrub}
        onClickCapture={(e) => {
          // Not a click made with the keyboard, which comes without a press.
          if (tookThumb.current && e.detail > 0) e.stopPropagation();
          tookThumb.current = false;
        }}
      >
        <Slider
          className="page-slider"
          min={1}
          max={count}
          step={1}
          value={shown}
          disabled={count < 2}
          aria-label="Page"
          aria-valuetext={words.length ? `${shown}, ${words.join(', ')}` : undefined}
          onChange={(e) => {
            // While dragging, only the preview follows, to the page that startScrub and the effect above work out; the page turns on release.
            if (drag.current) return;
            const page = Number(e.currentTarget.value);
            // An arrow key on the slider goes one page on or back: a page turn, with nothing to come back from.
            if (Math.abs(page - position.page) === 1) setPosition(scoreId, { page, half: false });
            else goTo(page);
          }}
        />
        {map && <SliderMap scoreId={scoreId} map={map} />}
        {scrub !== null && <ScrubPreview scoreId={scoreId} page={scrub} count={count} words={words} />}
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
