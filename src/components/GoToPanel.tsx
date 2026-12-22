import { useEffect, useRef, useState } from 'react';
import { inOrder, isBar, placeName } from '../places';
import { usePresence } from '../presence';
import { useStore } from '../store';
import type { Place } from '../types';
import { Icon } from './Icon';

/** "From letter C." One tap on a letter, or type a bar number, and the page is there. */
export function GoToPanel() {
  const open = useStore((s) => s.panel === 'goto');
  const score = useStore((s) => (s.activeId ? s.scores[s.activeId] : null));
  const page = useStore((s) => (s.activeId ? s.positions[s.activeId]?.page : 1)) ?? 1;
  const { setPanel, setAnnotating, setTool, goToPlace } = useStore.getState();
  const [missing, setMissing] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const places = inOrder(score?.places ?? []);
  const bars = places.filter(isBar);
  const letters = places.filter((p) => !isBar(p));

  useEffect(() => {
    if (!open) return;
    setMissing(null);
    // Bars are typed. With letters only, a tap does it, and the keyboard would just cover them.
    if (bars.length) input.current?.select();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const { mounted, closing } = usePresence(open && !!score);
  if (!mounted || !score) return null;

  const go = async (query: string) => {
    if (!query.trim()) return;
    if (await goToPlace(query)) setPanel(null);
    else setMissing(query.trim());
  };
  const jump = (place: Place) => {
    const { settings, setBarsVisible, showSpot } = useStore.getState();
    if (settings.autoHideBars) setBarsVisible(false);
    showSpot(score.id, { page: place.page, x: place.x, y: place.y });
    setPanel(null);
  };
  const grid = (list: Place[], label: string) =>
    list.length > 0 && (
      <div className="place-grid" role="group" aria-label={label}>
        {list.map((place) => (
          <button key={place.id} className={place.page === page ? 'is-here' : ''} aria-label={`Go to ${placeName(place.label)}, page ${place.page}`} onClick={() => jump(place)}>
            {place.label}
            <small>p. {place.page}</small>
          </button>
        ))}
      </div>
    );

  return (
    <div className={`presence${closing ? ' is-closing' : ''}`}>
      <div className="scrim" onClick={() => setPanel(null)} />
      <aside className="drawer drawer-right" aria-label="Go to a bar or letter">
        <div className="drawer-head">
          <h2>Go to</h2>
          <button className="icon-btn" aria-label="Close" onClick={() => setPanel(null)}>
            <Icon name="close" />
          </button>
        </div>
        <div className="drawer-body">
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              void go(input.current?.value ?? '');
            }}
          >
            <input ref={input} autoFocus={bars.length > 0} autoComplete="off" enterKeyHint="go" placeholder="Bar, letter or “page 5”" aria-label="Bar, letter or page" onChange={() => setMissing(null)} onKeyDown={(e) => e.key === 'Escape' && setPanel(null)} />
            <button className="btn btn-primary" type="submit">
              Go
            </button>
          </form>
          {missing && (
            <p className="empty" role="status">
              {/^\d+$/.test(missing) && !bars.length ? `No bar numbers are marked yet, so bar ${missing} cannot be found.` : `“${missing}” is not marked in this score.`}
            </p>
          )}
          {grid(letters, 'Letters')}
          {grid(bars, 'Bars')}
          {!places.length && <p className="empty">Mark the rehearsal letters, or the first bar of each page. When somebody says “from C” or “bar 112”, you are there in a tap or two. Bars in between are worked out.</p>}
          <button
            className="btn"
            onClick={() => {
              setAnnotating(true);
              setTool('place');
              setPanel(null);
            }}
          >
            {places.length ? 'Mark more, or change them' : 'Mark bars and letters'}
          </button>
        </div>
      </aside>
    </div>
  );
}
