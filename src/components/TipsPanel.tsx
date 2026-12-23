import { useEffect, useRef, type ReactNode } from 'react';
import { usePresence } from '../presence';
import { useStore } from '../store';
import { startTour } from '../tour';
import { TOOL_KEYS, type Tool } from '../types';
import { Icon, type IconName } from './Icon';

/** Small pictures of a gesture on a 40 by 40 field. Filled dots are fingertips. */
const page = <rect x="8" y="4" width="24" height="32" rx="2" className="tip-page" />;
const dot = (x: number, y: number, r = 3.6) => <circle key={`${x},${y}`} cx={x} cy={y} r={r} className="tip-dot" />;
const PICTURES = {
  edges: (
    <>
      {page}
      {dot(9, 20)}
      {dot(31, 20)}
    </>
  ),
  swipe: (
    <>
      {page}
      {dot(27, 20)}
      <path d="M21 20h-9M15.5 16.5L12 20l3.5 3.5" />
    </>
  ),
  middle: (
    <>
      {page}
      {dot(20, 20)}
    </>
  ),
  double: (
    <>
      {page}
      {dot(20, 20)}
      <circle cx="20" cy="20" r="7.5" />
    </>
  ),
  pinch: (
    <>
      {dot(15, 25)}
      {dot(25, 15)}
      <path d="M11 29l-6 6M5 30v5h5M29 11l6-6M30 5h5v5" />
    </>
  ),
  slider: (
    <>
      <path d="M4 31h32" />
      {dot(24, 31)}
      <rect x="17" y="6" width="14" height="18" rx="2" className="tip-page" />
    </>
  ),
  straighten: <path d="M4 14c3-3 5 2 8-1s5 2 8-1 5 2 8-1 4 1 8-1M4 29h32" />,
  move: (
    <>
      <path d="M5 29c3-6 6-6 8 0s5 6 8 0" strokeDasharray="2 3.4" />
      <path d="M18 14c3-6 6-6 8 0s5 6 8 0M15 23l4-4" />
    </>
  ),
  two: (
    <>
      {page}
      {dot(15.5, 21)}
      {dot(24.5, 19)}
    </>
  ),
  three: (
    <>
      {page}
      {dot(13.5, 22)}
      {dot(20, 18)}
      {dot(26.5, 20)}
    </>
  ),
  tab: (
    <>
      <path d="M3 28V16a3 3 0 0 1 3-3h13a3 3 0 0 1 3 3v12M3 28h34" />
      {dot(12.5, 20.5)}
      <path d="M27 20.5h9M32.5 17l3.5 3.5-3.5 3.5" />
    </>
  ),
};

type Picture = keyof typeof PICTURES | { icon: IconName };

function Tip({ picture, how, children }: { picture: Picture; how: string; children: ReactNode }) {
  return (
    <li className="tip">
      <span className="tip-picture" aria-hidden="true">
        {typeof picture === 'string' ? (
          <svg viewBox="0 0 40 40" width={40} height={40} focusable="false">
            {PICTURES[picture]}
          </svg>
        ) : (
          <Icon name={picture.icon} size={28} />
        )}
      </span>
      <span className="tip-text">
        <strong>{how}</strong>
        <span>{children}</span>
      </span>
    </li>
  );
}

/** What the palette calls each tool. */
const TOOL_NAMES: Record<Tool, string> = {
  pen: 'Pen',
  highlighter: 'Highlighter',
  eraser: 'Eraser',
  stamp: 'Stamps',
  text: 'Text',
  shape: 'Lines and shapes',
  select: 'Select',
  snip: 'Copy bars',
  link: 'Jump link',
  note: 'Note',
  cut: 'Cut',
  carry: 'Turn early',
  place: 'Bars, letters',
  whiteout: 'White-out',
  tempo: 'Tempo mark',
};

/** Keys, each list item one way of pressing them; the parts of a combination are joined by a plus. */
function Keys({ keys, children }: { keys: string[]; children: ReactNode }) {
  return (
    <li>
      <span className="tip-keys">
        {keys.map((key) => (
          <kbd key={key}>{key}</kbd>
        ))}
      </span>
      <span>{children}</span>
    </li>
  );
}

/** Where there is a Back button or swipe, it closes things as Esc does: see back.ts. */
const ANDROID = /Android/.test(navigator.userAgent);
const MOD = /Mac|iP(ad|hone)/.test(navigator.platform) ? '⌘' : 'Ctrl ';

/** What the gestures and tools do, for finding the ones nobody would guess. Said as the settings have it now. */
export function TipsPanel() {
  const open = useStore((s) => s.panel === 'tips');
  const scrolling = useStore((s) => s.settings.layout === 'scroll');
  const penStarts = useStore((s) => s.settings.penStarts);
  const stylusOnly = useStore((s) => s.settings.stylusOnly);
  const { setPanel } = useStore.getState();
  const { mounted, closing } = usePresence(open);
  const body = useRef<HTMLDivElement>(null);
  // So that the arrow and page keys scroll it.
  useEffect(() => {
    if (open) body.current?.focus();
  }, [open]);
  if (!mounted) return null;
  return (
    <div className={`presence${closing ? ' is-closing' : ''}`}>
      <div className="scrim" onClick={() => setPanel(null)} />
      <aside className="drawer drawer-right" aria-label="Tips">
        <div className="drawer-head">
          <h2>Tips</h2>
          <button className="icon-btn" aria-label="Close" onClick={() => setPanel(null)}>
            <Icon name="close" />
          </button>
        </div>
        <div className="drawer-body tips" ref={body} tabIndex={-1}>
          <div className="tips-tour">
            <p>Five things to try on a sample score. It takes about two minutes.</p>
            <button className="btn btn-primary" onClick={() => void startTour()}>
              Take the tour
            </button>
          </div>
          <h2 className="drawer-subhead">Reading</h2>
          <ul>
            <Tip picture="edges" how="Tap the left or right edge">
              {scrolling ? 'Scroll back or on by a screen' : 'Turn the page. A swipe does too'}
            </Tip>
            <Tip picture="middle" how="Tap the middle">
              Show or hide the bars
            </Tip>
            <Tip picture="double" how="Double tap the middle">
              Zoom in on that spot, and out again
            </Tip>
            <Tip picture="pinch" how="Pinch with two fingers">
              Zoom in, then drag to move around
            </Tip>
            <Tip picture="slider" how="Drag the page slider">
              See each page before you let go
            </Tip>
            <Tip picture={{ icon: 'grid' }} how="Tap the page number">
              See all pages at once
            </Tip>
            <Tip picture={{ icon: 'goto' }} how="Tap a letter above the page slider">
              Go to that rehearsal letter
            </Tip>
            <Tip picture={{ icon: 'back' }} how="After going somewhere, tap Back to page…">
              Return to where you were
            </Tip>
            <Tip picture={{ icon: 'right' }} how="Turn on twice at the end">
              Carry on into the next open score
            </Tip>
            <Tip picture="tab" how="Hold a tab, then drag it">
              Put the open scores in another order
            </Tip>
            <Tip picture={{ icon: 'finger' }} how="Press and hold a button">
              See its name
            </Tip>
          </ul>

          <h2 className="drawer-subhead">With a stylus or finger</h2>
          <ul>
            {penStarts && (
              <Tip picture={{ icon: 'pen' }} how="Touch the page with a stylus">
                It writes at once, with no button first
              </Tip>
            )}
            <Tip picture="two" how="Tap with two fingers">
              Undo, while the tools are showing
            </Tip>
            <Tip picture="three" how="Tap with three fingers">
              Redo
            </Tip>
            <Tip picture="straighten" how="Hold still before you lift">
              Tidies up a line, arrow, box or circle
            </Tip>
            <Tip picture="move" how="Hold the pen on a marking">
              Pick it up, then drag it to move it
            </Tip>
            <Tip picture={{ icon: 'eraser' }} how="Hold the stylus button">
              Erase with any tool. An eraser end does too
            </Tip>
            <Tip picture={{ icon: 'highlighter' }} how="Tap the same tool again">
              Choose its size, and any colour
            </Tip>
            <Tip picture={{ icon: 'stamp' }} how="Select a drawing, then Save as stamp">
              Keep a sign of your own to use again
            </Tip>
            {stylusOnly && (
              <Tip picture={{ icon: 'finger' }} how="Rest your hand on the page">
                Only the stylus writes. Fingers turn and zoom
              </Tip>
            )}
          </ul>

          <h2 className="drawer-subhead">Rehearsing and practising</h2>
          <ul>
            <Tip picture={{ icon: 'flag' }} how="Hold a finger on the page">
              Flag a spot to practise, while reading
            </Tip>
            <Tip picture={{ icon: 'goto' }} how="Go to a bar or letter">
              Mark them once, then go there by name
            </Tip>
            <Tip picture={{ icon: 'metronome' }} how="Tap a tempo mark on the page">
              Starts the metronome at that tempo. Add one with the tools
            </Tip>
            <Tip picture={{ icon: 'loupe' }} how="Magnifying glass, in the ⋯ menu">
              Drag it over a cramped passage
            </Tip>
            {!scrolling && (
              <Tip picture={{ icon: 'turn' }} how="Turn early, with the tools">
                Shows the last bars on the next page as well
              </Tip>
            )}
            {!scrolling && (
              <Tip picture={{ icon: 'repeat' }} how="Play order, in the ⋯ menu">
                Set up a repeat once, then only turn forward
              </Tip>
            )}
            <Tip picture={{ icon: 'cut' }} how="Cut, with the tools">
              Grey out bars that are not played
            </Tip>
            <Tip picture={{ icon: 'lock' }} how="Hold the lock">
              Only page turns and jump links work, until you hold it again
            </Tip>
          </ul>

          <h2 className="drawer-subhead">Keyboard and pedal</h2>
          <ul className="tip-key-list">
            <Keys keys={['→', '↓', 'Page Down', 'Space']}>Next page. Pedals send these</Keys>
            <Keys keys={['←', '↑', 'Page Up']}>Page before</Keys>
            <Keys keys={['Home', 'End']}>First or last page</Keys>
            <Keys keys={['[', ']']}>Tab before or after</Keys>
            <Keys keys={['G']}>Go to a bar or letter</Keys>
            <Keys keys={[`${MOD}F`]}>Find in this score</Keys>
            <Keys keys={[`${MOD}Z`]}>Undo. With Shift, redo</Keys>
            <Keys keys={ANDROID ? ['Esc', 'Back'] : ['Esc']}>Close, or stop marking</Keys>
            <Keys keys={['?']}>These tips</Keys>
          </ul>
          <h3 className="tip-subhead">Tools</h3>
          <ul className="tip-key-list tip-tools">
            {Object.entries(TOOL_KEYS).map(([key, tool]) => (
              <Keys key={key} keys={[key.toUpperCase()]}>
                {TOOL_NAMES[tool]}
              </Keys>
            ))}
          </ul>
          <h3 className="tip-subhead">While marking</h3>
          <ul className="tip-key-list">
            <Keys keys={['1', '2', '3']}>Colours on the palette</Keys>
            <Keys keys={[`${MOD}C`, `${MOD}V`, `${MOD}D`]}>Copy, paste, duplicate</Keys>
            <Keys keys={['Delete']}>Remove what is selected</Keys>
          </ul>
        </div>
      </aside>
    </div>
  );
}
