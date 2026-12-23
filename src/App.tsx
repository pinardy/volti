import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
import { TipsPanel } from './components/TipsPanel';
import { useBackCloses } from './back';
import { TourCard } from './components/TourCard';
import { WayBack } from './components/WayBack';
import { Welcome } from './components/Welcome';
import { Loupe } from './components/Loupe';
import { NoteCard } from './components/NoteCard';
import { TempoCard } from './components/TempoCard';
import { PasswordDialog } from './components/PasswordDialog';
import { PlayOrderPanel } from './components/PlayOrderPanel';
import { SearchPanel } from './components/SearchPanel';
import { isPdf } from './files';
import { startHints, toastMs } from './hints';
import { receiveFiles } from './openWith';
import { forgetDrawn } from './pdf';
import { orderOf, timeName, timeThrough } from './playOrder';
import { usePresence } from './presence';
import { takesColour, useStore } from './store';
import { isImporting } from './store/importing';
import { useTour } from './tour';
import { TOOL_KEYS } from './types';
import { reloadForUpdate, startUpdates, UPDATE_TEXT } from './update';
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

/** Shown once, over the first score opened: where to tap. Any tap dismisses it. */
function GestureHint() {
  // The tour's first step says the same, and is about doing it.
  const touring = useTour((s) => !!s.step);
  const show = useStore((s) => s.ready && !s.gestureHintSeen && !!s.activeId && !s.locked && !s.annotating && !s.panel && !s.importing) && !touring;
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
    const timer = setTimeout(() => setExpired(toast.at), toastMs(toast));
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

/** One-time hints about gestures nothing on screen shows. */
function useHints() {
  useEffect(
    () =>
      startHints({
        wanted(hint) {
          const s = useStore.getState();
          // Two fingers and a press and hold are for a touch screen. Flags made before there were hints show the gesture is known.
          if ((hint === 'undo' || hint === 'flag') && !navigator.maxTouchPoints) return false;
          if (hint === 'flag' && Object.values(s.scores).some((score) => score.flags?.length)) return false;
          return !s.hintsSeen.includes(hint);
        },
        free(hint) {
          const s = useStore.getState();
          // The tour does the talking while it lasts.
          if (useTour.getState().step) return false;
          if (s.locked || !s.activeId || !s.gestureHintSeen || s.panel || s.toolsOpen || s.openNote || s.pendingLink || s.importing || s.passwordAsk) return false;
          // About reading, so not while marking. And with the bars gone again, the music goes on.
          if ((hint === 'flag' || hint === 'loupe') && s.annotating) return false;
          if (hint === 'flag' && !s.barsVisible) return false;
          if (document.activeElement?.closest('input:not([type="range"]), textarea, select')) return false;
          // No message is cut short, least of all one that offers Undo.
          return !s.toast || Date.now() - s.toast.at >= toastMs(s.toast);
        },
        show: (text) => useStore.getState().showToast(text),
        remember: (hint) => useStore.getState().rememberHint(hint),
      }),
    [],
  );
}

/** Says once that a new version is ready. The menu and the welcome screen go on offering it. */
function useUpdates() {
  useEffect(
    () =>
      startUpdates({
        free() {
          const s = useStore.getState();
          if (!s.ready || document.visibilityState !== 'visible' || useTour.getState().step) return false;
          if (s.locked || s.panel || s.toolsOpen || s.toolsBusy || s.openNote || s.pendingLink || s.importing || s.passwordAsk || isImporting()) return false;
          // Not while marking or with the magnifying glass. With the bars gone the music goes on, and the first-run picture comes first.
          if (s.activeId && (s.annotating || s.loupe || !s.barsVisible || !s.gestureHintSeen)) return false;
          if (document.querySelector('.menu') || document.activeElement?.closest('input:not([type="range"]), textarea, select')) return false;
          // No message is cut short, least of all a hint, which is never shown again.
          return !s.toast || Date.now() - s.toast.at >= toastMs(s.toast);
        },
        show: () => useStore.getState().showToast(UPDATE_TEXT, { label: 'Reload', run: reloadForUpdate }),
      }),
    [],
  );
}

/** With the bars hidden, each page turn briefly shows where you are in the piece. */
function PageFlash() {
  const page = useStore((s) => (s.activeId ? s.positions[s.activeId]?.page : undefined));
  const count = useStore((s) => (s.activeId ? s.scores[s.activeId]?.pageCount : undefined));
  const activeId = useStore((s) => s.activeId);
  // With a play order the same page comes again, and a turn can lead to the page that is up already.
  const step = useStore((s) => (s.activeId ? s.positions[s.activeId]?.step : undefined));
  const [shown, setShown] = useState<{ key: string; text: string; time: number } | null>(null);
  const last = useRef('');
  useEffect(() => {
    const key = `${activeId}:${page}:${step ?? ''}`;
    const changed = last.current !== '' && last.current !== key;
    last.current = key;
    if (!changed || !page || !count) return;
    // Which time through the page this is, where the play order brings it more than once.
    const s = useStore.getState();
    const score = activeId ? s.scores[activeId] : undefined;
    const order = score && s.settings.layout === 'pages' && orderOf(score);
    const time = (order && timeThrough(order, { page, step }, s.spread, score.cutPages)?.time) || 0;
    setShown({ key, text: `${page} / ${count}`, time });
    const timer = setTimeout(() => setShown(null), 1700);
    return () => clearTimeout(timer);
  }, [activeId, page, step, count]);
  if (!shown) return null;
  return (
    <div key={shown.key} className="page-flash" aria-hidden="true">
      {shown.text}
      {shown.time > 0 && <small className="page-time">{timeName(shown.time)}</small>}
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

/**
 * When the pages of the score on screen are replaced (edited, restored, another PDF put in their place), the
 * viewer showing the old pages gives their pictures back to the page cache as it goes, and the viewer that
 * follows would find them there and show them. This sits in front of the viewer, so it has its turn in
 * between: after the old viewer has gone, and before the new one looks.
 */
function FreshPages({ scoreId, rev }: { scoreId: string; rev: number }) {
  const last = useRef({ scoreId, rev });
  useLayoutEffect(() => {
    if (last.current.scoreId === scoreId && last.current.rev !== rev) forgetDrawn(scoreId);
    last.current = { scoreId, rev };
  }, [scoreId, rev]);
  return null;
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
  // A tap on a tempo mark starts the metronome without opening its card.
  const tempoPlaying = useStore((s) => !!s.tempoPlaying);
  useTheme();
  useHints();
  useUpdates();
  const pendingLink = useStore((s) => s.pendingLink);
  const locked = useStore((s) => s.locked);
  // Back closes what was opened last: see back.ts. Without a score or under the lock there are no tools to put away.
  const panelOpen = useStore((s) => s.panel !== null);
  const loupe = useStore((s) => s.loupe);
  useBackCloses(annotating && !!activeId && !locked, () => useStore.getState().setAnnotating(false));
  useBackCloses(!!pendingLink, () => useStore.getState().cancelLink());
  useBackCloses(panelOpen, () => useStore.getState().setPanel(null));
  useBackCloses(toolsOpen, () => useStore.getState().setToolsOpen(false));
  useBackCloses(loupe, () => useStore.getState().setLoupe(false));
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
        if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) s.turn(1, false, e.repeat);
        else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) s.turn(-1, false, e.repeat);
        else return;
        e.preventDefault();
        return;
      }
      // While the tips are read, the arrow and page keys scroll them.
      if (s.panel === 'tips' && e.key !== 'Escape' && e.key !== '?') return;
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
          s.turn(1, false, e.repeat);
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
        case 'PageUp':
        case 'Backspace':
          e.preventDefault();
          s.turn(-1, false, e.repeat);
          break;
        case 'Home':
          s.goToEdge(-1);
          break;
        case 'End':
          s.goToEdge(1);
          break;
        case ']':
          s.stepTab(1);
          break;
        case '[':
          s.stepTab(-1);
          break;
        case '?':
          if (!s.panel || s.panel === 'tips') s.setPanel(s.panel ? null : 'tips');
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
        {activeId && <FreshPages scoreId={activeId} rev={rev} />}
        {activeId ? <Viewer key={`${activeId}:${rev}`} scoreId={activeId} /> : <Welcome />}
        {/* Holds a still picture of the previous score while a newly opened tab draws its pages. */}
        <div className="viewer-cover" ref={coverRef} />
        <LinkBanner />
        <FaceTurns />
        <GestureHint />
        <TourCard />
        <WayBack />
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
          <TipsPanel />
          <OverviewPanel />
          <PlayOrderPanel />
          <CropPanel />
          <LayersPanel />
          {(tools.mounted || toolsBusy || tempoPlaying) && <ToolsCard closing={tools.closing} open={tools.mounted} />}
        </>
      )}
      <ScanPanel />
      <NoteCard />
      <TempoCard />
      <PasswordDialog />
      {lockOn && <LockBadge />}
      <ImportProgress />
      <Toast />
    </div>
  );
}
