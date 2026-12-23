import { useEffect, useRef, useState } from 'react';
import { usePresence } from '../presence';
import { MAX_HITS, searchScore, type Hit } from '../search';
import { useStore } from '../store';
import { Icon } from './Icon';

const SOURCES = { print: '', text: ', your text', note: ', your note', tempo: ', your tempo mark' };

/** Find words in the score: its printed text, and the text and notes written on it. */
export function SearchPanel() {
  const open = useStore((s) => s.panel === 'search');
  const score = useStore((s) => (s.activeId ? s.scores[s.activeId] : null));
  const { setPanel, showSpot } = useStore.getState();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'scan' | 'failed'>('idle');
  const input = useRef<HTMLInputElement>(null);
  const scoreId = score?.id;
  const words = query.trim();

  useEffect(() => {
    if (open) input.current?.select();
  }, [open]);

  // Searched as you type. Opening the panel again looks once more, as there may be new markings.
  useEffect(() => {
    if (!open || !scoreId) return;
    setHits([]);
    setState(words ? 'busy' : 'idle');
    if (!words) return;
    let current = true;
    const timer = setTimeout(() => {
      const found: Hit[] = [];
      searchScore(useStore.getState().scores[scoreId], words, (more) => {
        if (!current) return false;
        if (more.length) {
          found.push(...more);
          setHits(found.slice(0, MAX_HITS));
        }
        return found.length < MAX_HITS;
      }).then(
        ({ hasText }) => current && setState(hasText ? 'done' : 'scan'),
        () => current && setState('failed'),
      );
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [open, scoreId, words]);

  const { mounted, closing } = usePresence(open && !!score);
  if (!mounted || !score) return null;
  const go = (hit: Hit) => {
    setPanel(null);
    showSpot(score.id, { page: hit.page, x: hit.x, y: hit.y, box: { w: hit.w, h: hit.h } });
  };

  const status =
    state === 'busy' && !hits.length
      ? 'Searching…'
      : state === 'failed'
        ? 'This score could not be searched.'
        : state === 'scan' && !hits.length
          ? 'Nothing found. This score is a scan, a picture of the page, so only the text and notes you wrote on it can be searched.'
          : state === 'done' && !hits.length
            ? `“${words}” is not in this score.`
            : state === 'idle'
              ? 'Look for a title, a tempo marking, lyrics, or something you wrote.'
              : `${hits.length >= MAX_HITS ? `The first ${MAX_HITS}` : hits.length} ${hits.length === 1 ? 'match' : 'matches'}${state === 'busy' ? ' so far' : ''}`;

  return (
    <div className={`presence${closing ? ' is-closing' : ''}`}>
      <div className="scrim" onClick={() => setPanel(null)} />
      <aside className="drawer drawer-right" aria-label="Find in this score">
        <div className="drawer-head">
          <h2>Find</h2>
          <button className="icon-btn" aria-label="Close" onClick={() => setPanel(null)}>
            <Icon name="close" />
          </button>
        </div>
        <div className="drawer-body">
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (hits[0]) go(hits[0]);
            }}
          >
            <input
              ref={input}
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
              onKeyDown={(e) => e.key === 'Escape' && setPanel(null)}
              placeholder="Find in this score"
              aria-label="Find in this score"
              enterKeyHint="search"
            />
          </form>
          <p className="empty" role="status">
            {status}
          </p>
          <ul className="rows">
            {hits.map((hit, i) => (
              <li key={i} className="row">
                <button className="row-main" onClick={() => go(hit)}>
                  <span className="row-title found-text">
                    {hit.before}
                    <mark>{hit.match}</mark>
                    {hit.after}
                  </span>
                  <span className="row-sub">
                    Page {hit.page}
                    {SOURCES[hit.from]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}
