import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { failureText } from '../failure';
import { inWords, orderOf } from '../playOrder';
import { usePresence } from '../presence';
import { guardScroll, startReorder } from '../reorder';
import { useBackCloses } from '../back';
import { useStore } from '../store';
import type { Layout, PaperMode, Settings, Theme } from '../types';
import { reloadForUpdate, useUpdate } from '../update';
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

const revealed = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });

/** Up and down move through the menu, left and right through a choice, instead of turning the page behind it. */
function menuKeys(e: ReactKeyboardEvent<HTMLElement>) {
  const target = e.target as HTMLElement;
  if (target.closest('input') || e.ctrlKey || e.metaKey || e.altKey) return;
  const shown = (selector: string, within: Element) => [...within.querySelectorAll<HTMLElement>(selector)].filter((el) => el.offsetParent);
  const group = target.closest('[role="radiogroup"]');
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const choices = group ? shown('[role="radio"]', group) : [];
    const next = choices[choices.indexOf(target) + (e.key === 'ArrowRight' ? 1 : -1)];
    next?.focus();
    next?.click();
  } else {
    // A choice between several is one stop, at the one chosen.
    const stops = shown('.menu-item:not(:disabled), .menu-export .btn, [role="radio"][aria-checked="true"]', e.currentTarget);
    const at = stops.findIndex((el) => el === target || (!!group && group.contains(el)));
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? stops.length - 1 : at - 1, Home: 0, End: stops.length - 1 }[e.key];
    if (to === undefined) return;
    stops[(to + stops.length) % stops.length]?.focus();
  }
  e.preventDefault();
  e.stopPropagation();
}

/**
 * What you can do with the score, then the settings. Where there is room they stand side by side; on a
 * phone only the settings used often show at first, and the others are a level further in (`deeper`).
 */
function MoreMenu({ onClose, closing, byKeyboard }: { onClose(): void; closing: boolean; byKeyboard: boolean }) {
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

  const [deeper, setDeeper] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const deeperRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  // Opened with a key, the menu takes the focus, so the arrow keys work in it straight away.
  // Not on the update, which a second press of the same key would start.
  useEffect(() => {
    if (byKeyboard) menuRef.current?.querySelector<HTMLElement>('.menu-item:not(:disabled, .menu-update)')?.focus();
  }, [byKeyboard]);

  /** The row that was pressed is no longer there, so the focus goes to the one that leads back. */
  const goDeeper = (on: boolean) => {
    flushSync(() => setDeeper(on));
    menuRef.current!.scrollTop = 0;
    (on ? backRef : deeperRef).current?.focus();
  };

  const faceTurns = useStore((s) => s.faceTurns);
  const updateReady = useUpdate((s) => s.ready);
  const { setPanel, setLocked, setFaceTurns } = useStore.getState();

  const switchItem = (on: boolean, label: string, hint: string | null, onClick: () => void, icon?: IconName) => (
    <button className="menu-item" role="menuitemcheckbox" aria-checked={on} onClick={onClick}>
      {icon && (
        <span className="menu-icon">
          <Icon name={icon} size={20} />
        </span>
      )}
      <span className="menu-text">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <span className={`switch${on ? ' is-on' : ''}`} aria-hidden="true" />
    </button>
  );

  const toggle = (key: Toggle, label: string, hint: string | null = null) => switchItem(settings[key], label, hint, () => updateSettings({ [key]: !settings[key] }));

  const choice = <K extends 'layout' | 'paper' | 'theme'>(key: K, label: string, name: string, options: { mode: Settings[K]; label: string }[]) => (
    <div className="menu-field" role="radiogroup" aria-label={name}>
      <span>{label}</span>
      <div className="segments segments-inline">
        {options.map(({ mode, label }) => (
          <button key={mode} role="radio" aria-checked={settings[key] === mode} className={settings[key] === mode ? 'is-on' : ''} onClick={() => updateSettings({ [key]: mode })}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );

  const action = (icon: IconName, label: string, hint: string | null, onClick: () => void) => (
    <button className="menu-item" role="menuitem" disabled={!score} onClick={onClick}>
      <span className="menu-icon">
        <Icon name={icon} size={20} />
      </span>
      <span className="menu-text">
        {label}
        {hint && <small>{hint}</small>}
      </span>
    </button>
  );

  const openPanel = (panel: 'goto' | 'flags' | 'search' | 'layers' | 'crop' | 'tips' | 'order') => () => {
    setPanel(panel);
    onClose();
  };

  const fullscreen = !!document.fullscreenElement;

  /** For this score only, and it stays in the menu so the page behind shows what it does. */
  const cleanUp = (icon?: IconName) =>
    score && switchItem(!!score.cleanUp, 'Clean up a faint copy', 'Whiter paper and darker notes', () => useStore.getState().setCleanUp(score.id, !score.cleanUp), icon);

  /** The order the pages are played in, for this score. It is in the menu twice, like the row above: with the score where there is room for it. */
  const playOrder = (icon?: IconName) => {
    const words = score && orderOf(score) ? `Pages ${inWords(orderOf(score)!)}` : '';
    return (
      <button className="menu-item" role="menuitem" disabled={!score} onClick={openPanel('order')}>
        {icon && (
          <span className="menu-icon">
            <Icon name={icon} size={20} />
          </span>
        )}
        <span className="menu-text">
          Play order
          <small>{!words ? 'For repeats: every turn goes forward' : words.length > 36 ? 'Set for this score' : words}</small>
        </span>
      </button>
    );
  };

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
        // On a phone the menu is nearly as tall as the screen, and this may open below its edge.
        ref={revealed}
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
      <div className={`menu more-menu${deeper ? ' is-deeper' : ''}${closing ? ' is-closing' : ''}`} role="menu" aria-label="View options and export" ref={menuRef} onKeyDown={menuKeys}>
        <div className="menu-actions" role="group" aria-label="This score">
          {/* The message about it lasts a few seconds. This stays for as long as the new version waits. */}
          {updateReady && (
            <button className="menu-item menu-update" role="menuitem" onClick={reloadForUpdate}>
              <span className="menu-icon">
                <Icon name="rotate" size={20} />
              </span>
              <span className="menu-text">
                Update Volti
                <small>A new version is ready</small>
              </span>
            </button>
          )}
          <h3 className="menu-heading">This score</h3>
          {action('search', 'Find in this score', null, openPanel('search'))}
          {/* On a phone these two have no room in the bars. */}
          <div className="only-narrow">
            {action('goto', 'Go to a bar or letter', null, openPanel('goto'))}
            {action('flag', 'To practise', 'Spots you flagged with a press and hold', openPanel('flags'))}
          </div>
          {action('loupe', loupe ? 'Put the magnifying glass away' : 'Magnifying glass', null, () => {
            useStore.getState().setLoupe(!loupe);
            onClose();
          })}
          {action('lock', 'Performance lock', 'Ignores stray taps until you hold the lock', () => {
            setLocked(true);
            onClose();
          })}
          <div className="menu-roomy">{playOrder('repeat')}</div>
          {action('layers', 'Layers and sharing', 'Show, hide or send your markings', openPanel('layers'))}
          {action('crop', 'Crop margins', null, openPanel('crop'))}
          {/* Here where the menu has two columns. On a phone this level has no room left, and it is with the other settings. */}
          <div className="menu-roomy">{cleanUp('contrast')}</div>
          {action('download', working === 'export' ? 'Exporting…' : 'Export annotated PDF', null, () => choosePages('export'))}
          {pageChoice('export')}
          {action('print', working === 'print' ? 'Preparing to print…' : 'Print', null, () => choosePages('print'))}
          {pageChoice('print')}
        </div>
        <div className="menu-often" role="group" aria-label="Settings">
          <h3 className="menu-heading">Settings</h3>
          {choice('paper', 'Paper', 'Page colour', PAPERS)}
          {toggle('halfTurns', 'Half-page turns', 'Top half first, so you can read ahead')}
        </div>
        <div className="menu-rest" role="group" aria-label="More settings">
          <button className="menu-item menu-back" role="menuitem" aria-label="Back" ref={backRef} onClick={() => goDeeper(false)}>
            <span className="menu-icon">
              <Icon name="left" size={20} />
            </span>
            <span className="menu-text">More settings</span>
          </button>
          <div className="menu-tight">
            {cleanUp()}
            {playOrder()}
          </div>
          {choice('layout', 'Layout', 'Layout', LAYOUTS)}
          {toggle('twoPages', 'Two pages in landscape')}
          {toggle('continueTabs', 'Carry on into the next tab', 'At the end, turn twice for the next score')}
          {toggle('autoHideBars', 'Hide the bars when you turn', 'Tap the middle to bring them back')}
          {switchItem(faceTurns, 'Turn pages with your head', 'Right or left. Uses the front camera', () => {
            setFaceTurns(!faceTurns);
            onClose();
          })}
          {toggle('stylusOnly', 'Stylus only', 'Fingers and palms cannot mark the page')}
          {toggle('penStarts', 'Stylus starts marking', 'No need to tap Annotate first')}
          {choice('theme', 'Bars', 'Colour of the bars', THEMES)}
          {document.fullscreenEnabled &&
            switchItem(fullscreen, 'Full screen', null, () => {
              if (fullscreen) void document.exitFullscreen();
              else void document.documentElement.requestFullscreen().catch(() => {});
              onClose();
            })}
        </div>
        <div className="menu-foot">
          <button className="menu-item menu-deeper" role="menuitem" aria-haspopup="menu" ref={deeperRef} onClick={() => goDeeper(true)}>
            <span className="menu-icon">
              <Icon name="sliders" size={20} />
            </span>
            <span className="menu-text">More settings</span>
            <Icon name="right" size={18} />
          </button>
          {action('finger', 'Tips', null, openPanel('tips'))}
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
  const menuButton = useRef<HTMLButtonElement>(null);
  const [byKeyboard, setByKeyboard] = useState(false);
  const tabsRef = useRef<HTMLDivElement>(null);
  const [listOpen, setListOpen] = useState(false);
  const list = usePresence(listOpen, 140);
  // Which ends of the tab bar have more tabs scrolled out of sight.
  const [more, setMore] = useState({ left: false, right: false });

  useBackCloses(menuOpen, () => setMenuOpen(false));
  useBackCloses(listOpen, () => setListOpen(false));
  // Escape closes whichever menu is open, before it does anything else.
  useEffect(() => {
    if (!menuOpen && !listOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      // The focus would be lost with the menu it is in.
      if (document.activeElement?.closest('.more-menu')) menuButton.current?.focus();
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
          <button
            className="icon-btn"
            aria-label="View options and export"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            ref={menuButton}
            onClick={(e) => {
              // A press with Enter or Space counts no clicks.
              setByKeyboard(e.detail === 0);
              setMenuOpen(!menuOpen);
            }}
          >
            <Icon name="more" />
          </button>
          {menu.mounted && <MoreMenu onClose={() => setMenuOpen(false)} closing={menu.closing} byKeyboard={byKeyboard} />}
        </div>
      )}
    </header>
  );
}
