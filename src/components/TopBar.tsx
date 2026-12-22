import { useEffect, useRef, useState } from 'react';
import { failureText } from '../failure';
import { usePresence } from '../presence';
import { guardScroll, startReorder } from '../reorder';
import { useStore } from '../store';
import type { Layout, PaperMode, Settings, Theme } from '../types';
import { Icon, type IconName } from './Icon';

type Toggle = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

const LAYOUTS: { mode: Layout; label: string }[] = [
  { mode: 'pages', label: 'Turn pages' },
  { mode: 'scroll', label: 'Scroll' },
];

const PAPERS: { mode: PaperMode; label: string }[] = [
  { mode: 'white', label: 'White' },
  { mode: 'sepia', label: 'Sepia' },
  { mode: 'night', label: 'Night' },
  { mode: 'auto', label: 'Auto' },
];

const THEMES: { mode: Theme; label: string }[] = [
  { mode: 'dark', label: 'Dark' },
  { mode: 'light', label: 'Light' },
  { mode: 'auto', label: 'Auto' },
];

function MoreMenu({ onClose, closing }: { onClose(): void; closing: boolean }) {
  const settings = useStore((s) => s.settings);
  const updateSettings = useStore((s) => s.updateSettings);
  const score = useStore((s) => (s.activeId ? s.scores[s.activeId] : null));
  const showToast = useStore((s) => s.showToast);
  const [working, setWorking] = useState<'export' | 'print' | null>(null);
  // Exporting or printing a score of several pages first asks which pages to include.
  const [choosingPages, setChoosingPages] = useState<'export' | 'print' | null>(null);
  const position = useStore((s) => (s.activeId ? s.positions[s.activeId] : undefined));
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState('');

  const faceTurns = useStore((s) => s.faceTurns);
  const { setPanel, setLocked, setFaceTurns } = useStore.getState();

  const switchItem = (on: boolean, label: string, hint: string | null, onClick: () => void) => (
    <button className="menu-item" role="menuitemcheckbox" aria-checked={on} onClick={onClick}>
      <span className="menu-text">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <span className={`switch${on ? ' is-on' : ''}`} aria-hidden="true" />
    </button>
  );

  const toggle = (key: Toggle, label: string, hint: string) => switchItem(settings[key], label, hint, () => updateSettings({ [key]: !settings[key] }));

  const action = (icon: IconName, label: string, hint: string, onClick: () => void) => (
    <button className="menu-item" role="menuitem" disabled={!score} onClick={onClick}>
      <span className="menu-icon">
        <Icon name={icon} size={20} />
      </span>
      <span className="menu-text">
        {label}
        <small>{hint}</small>
      </span>
    </button>
  );

  const fullscreen = !!document.fullscreenElement;

  const loupe = useStore((s) => s.loupe);

  const output = async (how: 'export' | 'print', range?: { from: number; to: number }) => {
    if (!score || working) return;
    setWorking(how);
    try {
      // The exporter, with the PDF-writing library it needs, is fetched when first used.
      if (how === 'print') await (await import('../print')).printScore(score, range);
      else await (await import('../exportPdf')).exportAnnotatedPdf(score, range);
      onClose();
    } catch (error) {
      const failed = how === 'print' ? 'Printing failed' : 'Export failed';
      showToast(failureText(error, error instanceof Error ? `${failed}: ${error.message}` : `${failed}.`));
    } finally {
      setWorking(null);
    }
  };

  /** Straight away for a single page; otherwise open or close the choice of pages. */
  const choosePages = (how: 'export' | 'print') => {
    if (!score || score.pageCount < 2) return void output(how);
    if (!choosingPages) {
      const here = position?.page ?? 1;
      setFrom(String(here));
      setTo(String(here));
    }
    setChoosingPages(choosingPages === how ? null : how);
  };

  const pageChoice = (how: 'export' | 'print') =>
    choosingPages === how &&
    score && (
      <form
        className="menu-export"
        onSubmit={(e) => {
          e.preventDefault();
          const clamp = (v: string, fallback: number) => Math.min(score.pageCount, Math.max(1, Math.round(Number(v)) || fallback));
          const a = clamp(from, 1);
          const b = clamp(to, score.pageCount);
          void output(how, { from: Math.min(a, b), to: Math.max(a, b) });
        }}
      >
        <button type="button" className="btn" disabled={!!working} onClick={() => void output(how)}>
          All {score.pageCount} pages
        </button>
        <span className="menu-export-range">
          <label>
            Pages
            <input type="number" inputMode="numeric" min={1} max={score.pageCount} value={from} onChange={(e) => setFrom(e.currentTarget.value)} aria-label="First page" />
          </label>
          <label>
            to
            <input type="number" inputMode="numeric" min={1} max={score.pageCount} value={to} onChange={(e) => setTo(e.currentTarget.value)} aria-label="Last page" />
          </label>
          <button type="submit" className="btn btn-primary" disabled={!!working}>
            {how === 'print' ? 'Print' : 'Export'}
          </button>
        </span>
      </form>
    );

  return (
    <>
      {!closing && <div className="scrim scrim-clear" onClick={onClose} />}
      <div className={`menu${closing ? ' is-closing' : ''}`} role="menu">
        <div className="menu-col">
          <h3 className="menu-heading">View</h3>
          <div className="menu-field" role="radiogroup" aria-label="Layout">
            <span>Layout</span>
            <div className="segments segments-inline">
              {LAYOUTS.map(({ mode, label }) => (
                <button key={mode} role="radio" aria-checked={settings.layout === mode} className={settings.layout === mode ? 'is-on' : ''} onClick={() => updateSettings({ layout: mode })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="menu-field" role="radiogroup" aria-label="Page colour">
            <span>Paper</span>
            <div className="segments segments-inline">
              {PAPERS.map(({ mode, label }) => (
                <button key={mode} role="radio" aria-checked={settings.paper === mode} className={settings.paper === mode ? 'is-on' : ''} onClick={() => updateSettings({ paper: mode })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="menu-field" role="radiogroup" aria-label="Colour of the bars">
            <span>Bars</span>
            <div className="segments segments-inline">
              {THEMES.map(({ mode, label }) => (
                <button key={mode} role="radio" aria-checked={settings.theme === mode} className={settings.theme === mode ? 'is-on' : ''} onClick={() => updateSettings({ theme: mode })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          {toggle('twoPages', 'Two pages in landscape', 'Side by side when the tablet is turned')}
          {toggle('halfTurns', 'Half-page turns', 'The top half turns first, so you can read ahead')}
          {toggle('continueTabs', 'Carry on into the next tab', 'Turning past the last page opens the next score')}
          {toggle('autoHideBars', 'Hide the bars when you turn', 'The music gets the whole screen. Tap the middle to bring them back')}
          {document.fullscreenEnabled &&
            switchItem(fullscreen, 'Full screen', null, () => {
              if (fullscreen) void document.exitFullscreen();
              else void document.documentElement.requestFullscreen().catch(() => {});
              onClose();
            })}
        </div>
        <div className="menu-col">
          <h3 className="menu-heading">Input</h3>
          {toggle('stylusOnly', 'Stylus only', 'Fingers and a resting palm cannot mark the page')}
          {toggle('penStarts', 'Stylus starts marking', 'Touch the page with the stylus to write, without tapping Annotate first')}
          {switchItem(faceTurns, 'Turn pages with your head', 'Right for the next page, left to go back. Uses the front camera.', () => {
            setFaceTurns(!faceTurns);
            onClose();
          })}
          <h3 className="menu-heading">This score</h3>
          {/* On a phone these two have no room in the bars. */}
          <div className="only-narrow">
            {action('goto', 'Go to a bar or letter', 'Or mark where they are', () => {
              setPanel('goto');
              onClose();
            })}
            {action('flag', 'To practise', 'Spots you flagged with a press and hold', () => {
              setPanel('flags');
              onClose();
            })}
          </div>
          {action('search', 'Find in this score', 'Printed words, and text and notes you wrote', () => {
            setPanel('search');
            onClose();
          })}
          {action('loupe', loupe ? 'Put the magnifying glass away' : 'Magnifying glass', 'Drag it over a cramped passage', () => {
            useStore.getState().setLoupe(!loupe);
            onClose();
          })}
          {action('lock', 'Performance lock', 'Only page turns and jump links work until you hold the lock', () => {
            setLocked(true);
            onClose();
          })}
          {action('layers', 'Layers and sharing', 'Show or hide markings; send them to a stand partner', () => {
            setPanel('layers');
            onClose();
          })}
          {action('crop', 'Crop margins', 'Hide blank borders so the music is larger', () => {
            setPanel('crop');
            onClose();
          })}
          {action('download', working === 'export' ? 'Exporting…' : 'Export annotated PDF', 'A copy with your markings drawn in', () => choosePages('export'))}
          {pageChoice('export')}
          {action('print', working === 'print' ? 'Preparing to print…' : 'Print', 'On paper, with your markings', () => choosePages('print'))}
          {pageChoice('print')}
        </div>
      </div>
    </>
  );
}

/** The busy dot on the metronome button, flashed by each beat. It subscribes on its own so a beat does not redraw the whole bar. */
function ToolsBeat() {
  const hit = useStore((s) => s.toolsBeat);
  if (!hit) return null;
  return <span key={hit.n} className={`tools-beat${hit.countIn ? ' is-count-in' : hit.beat === 0 ? ' is-first' : ''}`} />;
}

export function TopBar() {
  const tabs = useStore((s) => s.tabs);
  const scores = useStore((s) => s.scores);
  const activeId = useStore((s) => s.activeId);
  const annotating = useStore((s) => s.annotating);
  const panel = useStore((s) => s.panel);
  const toolsOpen = useStore((s) => s.toolsOpen);
  const toolsBusy = useStore((s) => s.toolsBusy);
  const beating = useStore((s) => s.toolsBeat !== null);
  const { setActive, closeTab, moveTab, setPanel, setAnnotating, setToolsOpen } = useStore.getState();
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = usePresence(menuOpen, 140);
  const tabsRef = useRef<HTMLDivElement>(null);
  const [listOpen, setListOpen] = useState(false);
  const list = usePresence(listOpen, 140);
  // Which ends of the tab bar have more tabs scrolled out of sight.
  const [more, setMore] = useState({ left: false, right: false });

  // Escape closes whichever menu is open, before it does anything else.
  useEffect(() => {
    if (!menuOpen && !listOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      setMenuOpen(false);
      setListOpen(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [menuOpen, listOpen]);

  useEffect(() => guardScroll(tabsRef.current!), []);

  useEffect(() => {
    tabsRef.current?.querySelector('.tab.is-active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [activeId]);

  useEffect(() => {
    const el = tabsRef.current!;
    const measure = () => {
      const left = el.scrollLeft > 4;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, [tabs, activeId]);

  return (
    <header className="topbar">
      <button className="icon-btn" aria-label="Library" onClick={() => setPanel('library')}>
        <Icon name="library" />
      </button>
      <div className={`tabs${more.left ? ' more-left' : ''}${more.right ? ' more-right' : ''}`} role="tablist" aria-label="Open scores" ref={tabsRef}>
        {tabs.map((id) => (
          <div key={id} className={`tab${id === activeId ? ' is-active' : ''}`}>
            <button
              role="tab"
              aria-selected={id === activeId}
              className="tab-main"
              onClick={() => setActive(id)}
              // Drag a tab to reorder it: straight away with a mouse, after a press and hold with a finger.
              onPointerDown={(e) => startReorder(e, { item: e.currentTarget.parentElement!, container: tabsRef.current!, selector: '.tab', axis: 'x', holdForTouch: true, onDrop: moveTab })}
            >
              {scores[id]?.name}
            </button>
            <button className="tab-close" aria-label={`Close ${scores[id]?.name}`} onClick={() => closeTab(id)}>
              <Icon name="close" size={15} />
            </button>
          </div>
        ))}
        <button className="tab-add" aria-label="Open another score" onClick={() => setPanel('library')}>
          <Icon name="plus" size={20} />
        </button>
      </div>
      {(more.left || more.right || listOpen) && (
        <button className="tab-list" aria-label={`All ${tabs.length} open scores`} aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)}>
          <Icon name="down" size={20} />
        </button>
      )}
      {list.mounted && (
        <>
          {!list.closing && <div className="scrim scrim-clear" onClick={() => setListOpen(false)} />}
          <div className={`menu menu-list${list.closing ? ' is-closing' : ''}`} role="menu" aria-label="Open scores">
            {tabs.map((id, index) => (
              <button
                key={id}
                className="menu-item"
                role="menuitemradio"
                aria-checked={id === activeId}
                onClick={() => {
                  setActive(id);
                  setListOpen(false);
                }}
              >
                <span className="menu-icon">{id === activeId ? <Icon name="check" size={18} /> : <span className="menu-number">{index + 1}</span>}</span>
                <span className="menu-text">
                  {scores[id]?.name}
                  {scores[id]?.composer && <small>{scores[id]?.composer}</small>}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      {activeId && (
        <div className="actions">
          <button className={`icon-btn${annotating ? ' is-on' : ''}`} aria-label="Annotate" aria-pressed={annotating} onClick={() => setAnnotating(!annotating)}>
            <Icon name="pen" />
          </button>
          <button className={`icon-btn${panel === 'marks' ? ' is-on' : ''}`} aria-label="Bookmarks and jump links" onClick={() => setPanel(panel === 'marks' ? null : 'marks')}>
            <Icon name="bookmark" />
          </button>
          <button className={`icon-btn not-narrow${panel === 'flags' ? ' is-on' : ''}`} aria-label="To practise" onClick={() => setPanel(panel === 'flags' ? null : 'flags')}>
            <Icon name="flag" />
          </button>
          <button className={`icon-btn tools-btn${toolsOpen ? ' is-on' : ''}${toolsBusy && !toolsOpen ? ' is-busy' : ''}${beating && !toolsOpen ? ' is-beating' : ''}`} aria-label={toolsBusy && !toolsOpen ? 'Metronome and tuner. Still playing' : 'Metronome and tuner'} aria-pressed={toolsOpen} onClick={() => setToolsOpen(!toolsOpen)}>
            <Icon name="metronome" />
            {beating && !toolsOpen && <ToolsBeat />}
          </button>
          <button className="icon-btn" aria-label="View options and export" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
            <Icon name="more" />
          </button>
          {menu.mounted && <MoreMenu onClose={() => setMenuOpen(false)} closing={menu.closing} />}
        </div>
      )}
    </header>
  );
}
