import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { Icon } from './Icon';
import { Slider } from './Slider';
import { cachedThumbnail, thumbnail } from './Panels';

/** A small picture of the page under the finger while the page slider is dragged. */
function ScrubPreview({ scoreId, page, count }: { scoreId: string; page: number; count: number }) {
  const rev = useStore((s) => s.scores[scoreId]?.rev ?? 0);
  const paper = useStore((s) => s.settings.paper);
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
  }, [scoreId, page, rev]);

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

export function BottomBar() {
  const scoreId = useStore((s) => s.activeId);
  const score = useStore((s) => (s.activeId ? s.scores[s.activeId] : null));
  const position = useStore((s) => (s.activeId ? s.positions[s.activeId] : null)) ?? { page: 1, half: false };
  const spread = useStore((s) => s.spread);
  const { turn, goTo } = useStore.getState();
  const [scrub, setScrub] = useState<number | null>(null);
  const dragging = useRef(false);
  const scrubRef = useRef<number | null>(null);

  // A drag can end anywhere on screen, so listen for the release on the window.
  useEffect(() => {
    if (scrub === null) return;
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
  }, [scrub === null, goTo]);

  if (!score || !scoreId) return null;

  const count = score.pageCount;
  const left = spread ? position.page - ((position.page - 1) % 2) : position.page;
  let label = `${position.page}`;
  if (spread && left + 1 <= count) label = `${left}–${left + 1}`;
  else if (position.half) label = `${position.page}½`;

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
            } else goTo(page);
          }}
        />
        {scrub !== null && <ScrubPreview scoreId={scoreId} page={scrub} count={count} />}
      </div>
      <button className="page-count" data-tip="Show all pages" aria-live="polite" aria-label={`Page ${label} of ${count}. Show all pages`} onClick={() => useStore.getState().setPanel('overview')}>
        <Icon name="grid" size={16} />
        {label} <span>of {count}</span>
      </button>
      <button className="icon-btn" aria-label="Next page" onClick={() => turn(1, true)}>
        <Icon name="right" />
      </button>
    </footer>
  );
}
