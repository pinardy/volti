import { useEffect, useRef, useState } from 'react';
import { AnnotatePalette, PaletteHandle } from './components/AnnotatePalette';
import { BottomBar } from './components/BottomBar';
import { FlagsPanel } from './components/FlagsPanel';
import { GoToPanel } from './components/GoToPanel';
import { LibraryPanel } from './components/LibraryPanel';
import { MarksPanel } from './components/MarksPanel';
import { CropPanel, OverviewPanel } from './components/Panels';
import { ScanPanel } from './components/ScanPanel';
import { LayersPanel } from './components/LayersPanel';
import { Icon } from './components/Icon';
import { startFaceTurns } from './faceTurns';
import { ToolsCard } from './components/ToolsCard';
import { TopBar } from './components/TopBar';
import { Viewer } from './components/Viewer';
import { Cover } from './components/Cover';
import { Loupe } from './components/Loupe';
import { NoteCard } from './components/NoteCard';
import { PasswordDialog } from './components/PasswordDialog';
import { SearchPanel } from './components/SearchPanel';
import { isPdf, pickPdfs } from './files';
import { receiveFiles } from './openWith';
import { usePresence } from './presence';
import { usePaper } from './paper';
import { takesColour, useStore } from './store';
import { TOOL_KEYS } from './types';
import { useSeamlessSwitch } from './viewerSwap';

/** Performance lock: a small lock in the corner. Press and hold it to unlock, so a stray tap cannot. */
function LockBadge() {
  const setLocked = useStore((s) => s.setLocked);
  const [holding, setHolding] = useState(false);
  const timer = useRef(0);
  const start = () => {
    setHolding(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setHolding(false);
      setLocked(false);
      useStore.getState().showToast('Unlocked');
    }, 900);
  };
  const cancel = () => {
    setHolding(false);
    window.clearTimeout(timer.current);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button
      className={`lock-badge${holding ? ' is-holding' : ''}`}
      aria-label="Performance lock is on. Press and hold to unlock."
      onPointerDown={(e) => {
        e.stopPropagation();
        start();
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.repeat) {
          e.stopPropagation();
          start();
        }
      }}
      onKeyUp={(e) => e.key === 'Enter' && cancel()}
    >
      <svg viewBox="0 0 48 48" aria-hidden="true" className="lock-ring">
        <circle cx="24" cy="24" r="21" />
      </svg>
      <Icon name="lock" size={20} />
    </button>
  );
}

/** Runs head-turn page turns while switched on and a score is open. */
function FaceTurns() {
  const on = useStore((s) => s.faceTurns);
  const activeId = useStore((s) => s.activeId);
  const [status, setStatus] = useState<string>('loading');
  const open = on && !!activeId;
  useEffect(() => {
    if (!open) return;
    let stop: (() => void) | null = null;
    let cancelled = false;
    const s = useStore.getState();
    startFaceTurns(
      (dir) => useStore.getState().turn(dir),
      (st) => setStatus(st),
    )
      .then((fn) => {
        if (cancelled) fn();
        else stop = fn;
      })
      .catch((error: unknown) => {
        s.showToast(error instanceof Error ? error.message : 'Head tracking could not start.');
        s.setFaceTurns(false);
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [open]);
  if (!open) return null;
  const label = status === 'loading' ? 'Starting head turns…' : status === 'no-face' ? 'Head turns: face the screen' : 'Head turns on';
  return (
    <button className={`face-chip face-${status}`} onClick={() => useStore.getState().setFaceTurns(false)} aria-label={`${label}. Turn off`} data-tip="Turn off head turns">
      <Icon name="face" size={18} />
      <span>{label}</span>
    </button>
  );
}

const STAFF = (
  <svg viewBox="0 0 320 90" className="welcome-staff" aria-hidden="true">
    <g stroke="currentColor" strokeWidth="1.2" opacity="0.45">
      <path d="M0 25h320M0 35h320M0 45h320M0 55h320M0 65h320" />
    </g>
    <path d="M70 14c40-16 110-16 150 0" fill="none" stroke="var(--blue)" strokeWidth="3" strokeLinecap="round" />
    <path d="M252 2v14M252 2h16v14" fill="none" stroke="var(--red)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Shown when no score is open: a first-run invitation, or the scores played most recently. */
function Welcome() {
  const scores = useStore((s) => s.scores);
  const { setPanel, openScore } = useStore.getState();
  const paper = usePaper();
  const recent = Object.values(scores)
    .sort((a, b) => (b.openedAt ?? b.addedAt) - (a.openedAt ?? a.addedAt))
    .slice(0, 6);

  if (!recent.length) {
    return (
      <div className="welcome">
        {STAFF}
        <h1>Nothing on the stand yet</h1>
        <p>Add your PDF parts and scores. Each one opens in its own tab, and everything is kept on this tablet so it works without a connection.</p>
        <div className="welcome-actions">
          <button className="btn btn-primary btn-large" onClick={pickPdfs}>
            Add PDFs
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`welcome welcome-recent paper-${paper}`}>
      <h1>Back to the music</h1>
      <ul className="recent">
        {recent.map((score) => (
          <li key={score.id}>
            <button className="cover-main" onClick={() => openScore(score.id)}>
              <Cover score={score} />
              <span className="cover-title">{score.name}</span>
              {score.composer && <span className="cover-sub">{score.composer}</span>}
            </button>
          </li>
        ))}
      </ul>
      <div className="welcome-actions">
        <button className="btn btn-primary btn-large" onClick={() => setPanel('library')}>
          Open the library
        </button>
        <button className="btn btn-large" onClick={pickPdfs}>
          Add PDFs
        </button>
      </div>
    </div>
  );
}

/** Shown once, over the first score opened: where to tap. Any tap dismisses it. */
function GestureHint() {
  const show = useStore((s) => s.ready && !s.gestureHintSeen && !!s.activeId && !s.locked && !s.annotating && !s.panel && !s.importing);
  const scrolling = useStore((s) => s.settings.layout === 'scroll');
  const { mounted, closing } = usePresence(show, 200);
  if (!mounted) return null;
  const dismiss = () => useStore.getState().dismissGestureHint();
  return (
    <div className={`gesture-hint${closing ? ' is-closing' : ''}`} role="dialog" aria-label="How to turn pages" onPointerDown={(e) => e.stopPropagation()} onClick={dismiss}>
      <div className="gesture-zone">
        <Icon name="left" size={30} />
        <strong>Tap here</strong>
        <span>{scrolling ? 'to scroll back' : 'for the page before'}</span>
      </div>
      <div className="gesture-zone gesture-middle">
        <Icon name="finger" size={30} />
        <strong>Tap the middle</strong>
        <span>to hide or show the bars</span>
        <small>{scrolling ? 'A pedal or the arrow keys scroll too.' : 'You can also swipe, or use a pedal.'}</small>
        <button className="btn btn-primary" autoFocus>
          Got it
        </button>
      </div>
      <div className="gesture-zone">
        <Icon name="right" size={30} />
        <strong>Tap here</strong>
        <span>{scrolling ? 'to scroll on' : 'for the next page'}</span>
      </div>
    </div>
  );
}

function LinkBanner() {
  const pending = useStore((s) => s.pendingLink);
  const { setLinkLabel, cancelLink } = useStore.getState();
  if (!pending) return null;
  return (
    <div className="banner" role="status">
      <p>
        Jump from page {pending.page}. Go to the page it should land on (swipe, or use the page bar below), then tap the spot.
      </p>
      <input value={pending.label} onChange={(e) => setLinkLabel(e.currentTarget.value)} placeholder="Label, for example D.S. or Coda" aria-label="Jump link label" />
      <button className="btn" onClick={cancelLink}>
        Cancel
      </button>
    </div>
  );
}

function Toast() {
  const toast = useStore((s) => s.toast);
  const [expired, setExpired] = useState(0);
  useEffect(() => {
    if (!toast) return;
    // A toast that offers an action stays long enough to be read and reached.
    // So does a long one, such as what was left out of an import.
    const timer = setTimeout(() => setExpired(toast.at), toast.action ? 7000 : Math.min(12_000, Math.max(2600, toast.text.length * 60)));
    return () => clearTimeout(timer);
  }, [toast]);
  const showing = toast && toast.at > expired ? toast : null;
  return (
    <div className="toast" role="status" aria-live="polite">
      {showing && (
        <span key={showing.at} className={showing.action ? 'has-action' : undefined}>
          {showing.text}
          {showing.action && (
            <button
              onClick={() => {
                showing.action!.run();
                setExpired(showing.at);
              }}
            >
              {showing.action.label}
            </button>
          )}
        </span>
      )}
    </div>
  );
}

/** With the bars hidden, each page turn briefly shows where you are in the piece. */
function PageFlash() {
  const page = useStore((s) => (s.activeId ? s.positions[s.activeId]?.page : undefined));
  const count = useStore((s) => (s.activeId ? s.scores[s.activeId]?.pageCount : undefined));
  const activeId = useStore((s) => s.activeId);
  const [shown, setShown] = useState<{ key: string; text: string } | null>(null);
  const last = useRef('');
  useEffect(() => {
    const key = `${activeId}:${page}`;
    const changed = last.current !== '' && last.current !== key;
    last.current = key;
    if (!changed || !page || !count) return;
    setShown({ key, text: `${page} / ${count}` });
    const timer = setTimeout(() => setShown(null), 1700);
    return () => clearTimeout(timer);
  }, [activeId, page, count]);
  if (!shown) return null;
  return (
    <div key={shown.key} className="page-flash" aria-hidden="true">
      {shown.text}
    </div>
  );
}

/** Dark or light bars, following the device when set to Auto. */
function useTheme() {
  const theme = useStore((s) => s.settings.theme);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const light = theme === 'light' || (theme === 'auto' && media.matches);
      document.documentElement.dataset.theme = light ? 'light' : 'dark';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#e6e3db' : '#1f2123');
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
}

/** "Adding 4 of 30" while several files are imported. */
function ImportProgress() {
  const importing = useStore((s) => s.importing);
  if (!importing) return null;
  const { done, total } = importing;
  return (
    <div className="import-progress" role="status" aria-live="polite">
      <span>
        Adding {Math.min(done + 1, total)} of {total}…
      </span>
      <progress value={done} max={total} />
    </div>
  );
}

export default function App() {
  const ready = useStore((s) => s.ready);
  const activeId = useStore((s) => s.activeId);
  const annotating = useStore((s) => s.annotating);
  const barsVisible = useStore((s) => s.barsVisible);
  const autoHideBars = useStore((s) => s.settings.autoHideBars);
  const paletteDock = useStore((s) => s.settings.paletteDock);
  const toolsOpen = useStore((s) => s.toolsOpen);
  const tools = usePresence(toolsOpen);
  const toolsBusy = useStore((s) => s.toolsBusy);
  useTheme();
  const pendingLink = useStore((s) => s.pendingLink);
  const locked = useStore((s) => s.locked);
  const rev = useStore((s) => (s.activeId ? (s.scores[s.activeId]?.rev ?? 0) : 0));
  const stageRef = useRef<HTMLElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const [unreadable, setUnreadable] = useState<{ error: unknown } | null>(null);
  useSeamlessSwitch(stageRef, coverRef);

  useEffect(() => {
    // A library that cannot be read is thrown while drawing, where the screen for that can take over from an empty one.
    void useStore.getState().init().then(receiveFiles, (error: unknown) => setUnreadable({ error }));
  }, []);

  // Keyboard and Bluetooth page-turn pedals (which send arrow or page keys).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, select, textarea')) return;
      const s = useStore.getState();
      if (s.locked) {
        // Locked: pedals and arrow keys still turn pages; nothing else does anything.
        if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) s.turn(1);
        else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) s.turn(-1);
        else return;
        e.preventDefault();
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (s.annotating && mod && !e.shiftKey && ['c', 'v', 'd'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        if (e.key.toLowerCase() === 'c') s.copySelection();
        else if (e.key.toLowerCase() === 'v') s.paste();
        else s.duplicateSelection();
        return;
      }
      if (s.selection && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        s.deleteSelection();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'f' && s.activeId) {
        e.preventDefault();
        s.setPanel('search');
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Space and Enter belong to a focused button; everywhere else they turn the page.
      if ((e.key === ' ' || e.key === 'Enter') && target?.closest('button')) return;
      // A key for each tool, which also starts annotating, and 1 to 3 for the colours on the palette.
      const keyTool = TOOL_KEYS[e.key.toLowerCase()];
      if (keyTool && s.activeId && !s.panel && !e.repeat) {
        e.preventDefault();
        if (!s.annotating) s.setAnnotating(true);
        s.setTool(keyTool);
        return;
      }
      if (e.key.toLowerCase() === 'g' && s.activeId && !s.panel) {
        e.preventDefault();
        s.setPanel('goto');
        return;
      }
      if (s.annotating && ['1', '2', '3'].includes(e.key)) {
        const slots = s.tool === 'highlighter' ? s.highlightSlots : s.inkSlots;
        if (takesColour(s.tool) && (s.tool !== 'select' || s.selection)) s.setColor(slots[Number(e.key) - 1]);
        return;
      }
      switch (e.key) {
        case ' ':
        case 'Enter':
        case 'ArrowRight':
        case 'ArrowDown':
        case 'PageDown':
          e.preventDefault();
          s.turn(1);
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
        case 'PageUp':
        case 'Backspace':
          e.preventDefault();
          s.turn(-1);
          break;
        case 'Home':
          s.goTo(1);
          break;
        case 'End':
          if (s.activeId) s.goTo(s.scores[s.activeId].pageCount);
          break;
        case ']':
          s.stepTab(1);
          break;
        case '[':
          s.stepTab(-1);
          break;
        case 'Escape':
          if (s.selection) s.setSelection(null);
          else if (s.pendingLink) s.cancelLink();
          else if (s.panel) s.setPanel(null);
          else if (s.annotating) s.setAnnotating(false);
          else s.setBarsVisible(true);
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Keep the screen awake while a score is open.
  useEffect(() => {
    if (!activeId || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let released = false;
    const request = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock
        .request('screen')
        .then((sentinel) => {
          if (released) void sentinel.release();
          else lock = sentinel;
        })
        .catch(() => {});
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      released = true;
      document.removeEventListener('visibilitychange', request);
      void lock?.release();
    };
  }, [activeId]);

  // Dropping PDF files anywhere imports them.
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      const files = [...(e.dataTransfer?.files ?? [])].filter(isPdf);
      if (files.length) void useStore.getState().importFiles(files);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);

  if (unreadable) throw unreadable.error;
  if (!ready) return <div className="app" />;
  // Bars that come and go float over the page, so showing or hiding them never moves the music.
  // Bars that are always up take room of their own instead, so they never cover it.
  const barsOver = !!activeId && autoHideBars;
  // Annotating does not bring the bars back: its palette floats over the page, so the page stays put.
  // Floating bars step aside while annotating, or the top and bottom of the page could not be marked.
  const barsOff = !!activeId && !pendingLink && (!barsVisible || (barsOver && annotating));
  const lockOn = locked && !!activeId;

  return (
    <div className={`app${barsOver ? ' bars-over' : ''}${barsOff || lockOn ? ' bars-off' : ''}${lockOn ? ' is-locked' : ''}`}>
      <TopBar />
      <main className={`stage${annotating && activeId && !lockOn ? ` palette-${paletteDock}` : ''}`} ref={stageRef}>
        {activeId ? <Viewer key={`${activeId}:${rev}`} scoreId={activeId} /> : <Welcome />}
        {/* Holds a still picture of the previous score while a newly opened tab draws its pages. */}
        <div className="viewer-cover" ref={coverRef} />
        <LinkBanner />
        <FaceTurns />
        <GestureHint />
        {annotating && activeId && !lockOn && <AnnotatePalette />}
        <PaletteHandle />
        <Loupe />
        {(barsOff || lockOn) && <PageFlash />}
      </main>
      {activeId && <BottomBar />}
      {!lockOn && (
        <>
          <LibraryPanel />
          <MarksPanel />
          <SearchPanel />
          <GoToPanel />
          <FlagsPanel />
          <OverviewPanel />
          <CropPanel />
          <LayersPanel />
          {(tools.mounted || toolsBusy) && <ToolsCard closing={tools.closing} open={tools.mounted} />}
        </>
      )}
      <ScanPanel />
      <NoteCard />
      <PasswordDialog />
      {lockOn && <LockBadge />}
      <ImportProgress />
      <Toast />
    </div>
  );
}
