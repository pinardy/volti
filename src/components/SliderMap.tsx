import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { along, labelsShown, pieceMap, THUMB, xOfPage, type PieceMap } from '../pieceMap';
import { placeName } from '../places';
import { useStore } from '../store';

/**
 * The map of a score for its page slider (see pieceMap.ts). It is worked out again only when a letter, a flag,
 * a bookmark or a cut page changes: not when a page turns, and not when something is drawn on one.
 */
export function usePieceMap(scoreId: string | null): PieceMap | null {
  const count = useStore((s) => (scoreId ? s.scores[scoreId]?.pageCount : undefined));
  const places = useStore((s) => (scoreId ? s.scores[scoreId]?.places : undefined));
  const flags = useStore((s) => (scoreId ? s.scores[scoreId]?.flags : undefined));
  const bookmarks = useStore((s) => (scoreId ? s.scores[scoreId]?.bookmarks : undefined));
  const cutPages = useStore((s) => (scoreId ? s.scores[scoreId]?.cutPages : undefined));
  return useMemo(() => (count ? pieceMap({ pageCount: count, places, flags, bookmarks, cutPages }) : null), [count, places, flags, bookmarks, cutPages]);
}

/** As far from the slider's left edge as the middle of the thumb is at a page (or at a place between two pages), for the styles to work out. */
const across = (at: number, count: number) => `${THUMB / 2}px + ${along(at, count)} * (100% - ${THUMB}px)`;
const leftOf = (at: number, count: number) => `calc(${across(at, count)})`;

/**
 * What is marked along the page slider: the track itself with the pages that are cut greyed, a notch for each
 * bookmark, a tick for each page with a flag to practise, and the rehearsal letters. All of it lies under the
 * slider, so its thumb covers what it stands on, except the letters, which can be tapped.
 */
export const SliderMap = memo(function SliderMap({ scoreId, map }: { scoreId: string; map: PieceMap }) {
  const { count, letters } = map;
  const layer = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);
  const [sizes, setSizes] = useState<{ track: number; widths: Record<string, number> }>({ track: 0, widths: {} });
  const names = [...new Set(letters.map((l) => l.label))];
  const allNames = names.join('\n');

  // How wide each letter is depends on the device's font, and the track on the screen: both are measured.
  useLayoutEffect(() => {
    const [track, texts] = [layer.current, ruler.current];
    if (!track || !texts) return;
    const read = () => {
      const widths = Object.fromEntries([...texts.children].map((el) => [el.textContent ?? '', el.getBoundingClientRect().width]));
      const width = track.getBoundingClientRect().width;
      const measured = Object.keys(widths);
      setSizes((was) => (was.track === width && measured.length === Object.keys(was.widths).length && measured.every((name) => was.widths[name] === widths[name]) ? was : { track: width, widths }));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(track);
    watch.observe(texts);
    return () => watch.disconnect();
  }, [allNames]);

  const labels = useMemo(() => {
    const boxes = letters.map((l) => ({ at: xOfPage(l.at, count, sizes.track), width: sizes.widths[l.label] ?? 0 }));
    const shown = count > 1 ? labelsShown(boxes, sizes.track) : boxes.map(() => false);
    return boxes.map(({ width }, i) => ({ width, shown: shown[i] }));
  }, [letters, count, sizes]);

  const marked = count > 1;
  return (
    <>
      <div className="slider-map" ref={layer} aria-hidden="true">
        <span className="map-track">
          {marked &&
            map.cuts.map(({ from, to }) => (
              <span key={from} className="map-cut" data-from={from} data-to={to} style={{ left: from === 1 ? 0 : leftOf(from - 0.5, count), right: to === count ? 0 : `calc(100% - (${across(to + 0.5, count)}))` }} />
            ))}
        </span>
        {marked && map.bookmarks.map((page) => <span key={page} className="map-bookmark" data-page={page} style={{ left: leftOf(page, count) }} />)}
        {marked && map.flags.map((page) => <span key={page} className="map-flag" data-page={page} style={{ left: leftOf(page, count) }} />)}
        {/* A letter with no room for its name is a dot. */}
        {marked && sizes.track > 0 && letters.map((letter, i) => !labels[i].shown && <span key={letter.id} className="map-dot" data-page={letter.page} style={{ left: leftOf(letter.at, count) }} />)}
        <span className="map-ruler" ref={ruler}>
          {names.map((name) => (
            <span key={name} className="map-letter">
              {name}
            </span>
          ))}
        </span>
      </div>
      <div className="map-letters">
        {letters.map(
          (letter, i) =>
            labels[i].shown && (
              <button
                key={letter.id}
                className="map-letter"
                // The slider itself is the one stop here for the Tab key. Every letter is in "Go to a bar or letter" as well, which has a key of its own.
                tabIndex={-1}
                data-page={letter.page}
                aria-label={`Go to page ${letter.page}, ${placeName(letter.label)}`}
                style={{ left: `clamp(0px, calc(${across(letter.at, count)} - ${labels[i].width / 2}px), calc(100% - ${labels[i].width}px))`, width: labels[i].width }}
                onClick={(e) => {
                  // Left in focus, the letter would answer the next Space or Enter, which a pedal may send to turn the page.
                  e.currentTarget.blur();
                  useStore.getState().showPlace(scoreId, letter);
                }}
              >
                {letter.label}
              </button>
            ),
        )}
      </div>
    </>
  );
});
