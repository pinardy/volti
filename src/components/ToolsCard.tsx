import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { BAR_BEATS, TEMPO_MAX, TEMPO_MIN, TEMPO_START, tapTempo } from '../tempo';
import { Icon } from './Icon';
import { Slider } from './Slider';

type AudioContextCtor = typeof AudioContext;
const AudioCtx: AudioContextCtor | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;

/** The beat on show: which one, of how many, and whether it belongs to the count-in bar. `n` counts every beat since the start. */
type Hit = { n: number; beat: number; beats: number; countIn: boolean };

const SUBDIVISIONS: [parts: number, name: string][] = [
  [1, 'Off'],
  [2, 'Eighths'],
  [3, 'Triplets'],
  [4, 'Sixteenths'],
];

/** One dot per beat, the sounding one lit. Each beat mounts its dot afresh, so the flash restarts even in a bar of one. */
function BeatDots({ beats, hit }: { beats: number; hit: Hit | null }) {
  const count = hit?.countIn ? hit.beats : beats;
  return (
    <div className={`beats${hit?.countIn ? ' is-count-in' : ''}`} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span key={i === hit?.beat ? `on-${hit.n}` : i} className={`beat${i === 0 ? ' beat-first' : ''}${i === hit?.beat ? ' is-on' : ''}`} />
      ))}
    </div>
  );
}

function Metronome({ onRunning }: { onRunning(on: boolean): void }) {
  // Each score keeps its own tempo, beats and subdivision. A score that has none yet carries on with what was last set.
  const scoreId = useStore((s) => s.activeId);
  const [bpm, setBpmState] = useState(() => useStore.getState().scores[scoreId ?? '']?.tempo ?? TEMPO_START);
  const [beats, setBeatsState] = useState(() => useStore.getState().scores[scoreId ?? '']?.beats ?? 4);
  const [parts, setPartsState] = useState(() => useStore.getState().scores[scoreId ?? '']?.subdivision ?? 1);
  // Counting in and playing silently are habits of the player, not of the piece, so they are kept app-wide.
  const countIn = useStore((s) => s.settings.countIn);
  const silent = useStore((s) => s.settings.silentBeat);
  /*
   * A tempo mark on the page that was tapped (see tempo.ts). While the metronome plays from one, it sounds and shows
   * the mark's tempo, and the mark's bar if it has one. The score's own tempo and bar are kept as they are.
   */
  const mark = useStore((s) => s.tempoPlaying);
  const markKey = mark ? `${mark.scoreId}:${mark.page}:${mark.id}` : '';
  const { playTempo } = useStore.getState();
  // A tap on a mark is what brought the metronome up, when it starts out with one.
  const [running, setRunning] = useState(!!mark && !!AudioCtx);
  /** Counts the starts from a mark: each one begins afresh, with its own count-in. */
  const [markStarts, setMarkStarts] = useState(0);
  const lastMark = useRef(markKey);
  /** The mark was let go of by a change made by hand in the card, not stopped. */
  const takenOver = useRef(false);
  useEffect(() => {
    // Where there is no sound to make, a mark cannot play.
    if (markKey && !AudioCtx) return playTempo(null);
    if (markKey === lastMark.current) return;
    lastMark.current = markKey;
    if (markKey) {
      setRunning(true);
      setMarkStarts((n) => n + 1);
    } else if (takenOver.current) takenOver.current = false;
    else setRunning(false);
  }, [markKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const score = useStore.getState().scores[scoreId ?? ''];
    if (score?.tempo) setBpmState(score.tempo);
    if (score?.beats) setBeatsState(score.beats);
    if (score?.subdivision) setPartsState(score.subdivision);
    // A mark belongs to its score: in another one its tempo means nothing.
    const playing = useStore.getState().tempoPlaying;
    if (playing && playing.scoreId !== scoreId) playTempo(null);
  }, [scoreId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onRunning(running), [running]); // eslint-disable-line react-hooks/exhaustive-deps

  // Only a change made by hand is saved to the score, a moment after the last one, so dragging the slider writes once.
  const saveTimer = useRef(0);
  const own = useRef({ bpm, beats, parts });
  own.current = { bpm, beats, parts };
  const remember = (patch: { tempo?: number; beats?: number; subdivision?: number }) => {
    window.clearTimeout(saveTimer.current);
    const id = useStore.getState().activeId;
    if (id) saveTimer.current = window.setTimeout(() => useStore.getState().updateScore(id, { tempo: own.current.bpm, beats: own.current.beats, subdivision: own.current.parts, ...patch }), 400);
  };
  /**
   * A change of tempo or bar made by hand while a mark plays takes over from the mark: what sounds becomes the
   * metronome's own, and so the score's, and the change is made to that. The mark on the page is as it was.
   */
  const takeOver = () => {
    const playing = useStore.getState().tempoPlaying;
    if (!playing) return;
    setBpmState(playing.bpm);
    if (playing.beats) setBeatsState(playing.beats);
    takenOver.current = true;
    playTempo(null);
  };
  const setBpm = (next: number | ((bpm: number) => number)) => {
    const value = typeof next === 'function' ? next(live.current.bpm) : next;
    takeOver();
    setBpmState(value);
    remember({ tempo: value });
  };
  const setBeats = (value: number) => {
    takeOver();
    setBeatsState(value);
    remember({ beats: value });
  };
  const setParts = (value: number) => {
    setPartsState(value);
    remember({ subdivision: value });
  };
  const [hit, setHit] = useState<Hit | null>(null);
  // What sounds: the mark's tempo and bar while it plays, the metronome's own otherwise.
  const sounding = { bpm: mark?.bpm ?? bpm, beats: mark?.beats ?? beats };
  const live = useRef({ ...sounding, parts, countIn, silent });
  live.current = { ...sounding, parts, countIn, silent };
  const taps = useRef<number[]>([]);
  const output = useRef<{ ctx: AudioContext; gain: GainNode } | null>(null);

  useEffect(() => {
    if (!running || !AudioCtx) return;
    const ctx = new AudioCtx();
    // Every click passes through one gain, so the sound can go off and on mid-bar while the clock keeps running.
    const master = ctx.createGain();
    master.gain.value = live.current.silent ? 0 : 1;
    master.connect(ctx.destination);
    output.current = { ctx, gain: master };
    const click = (at: number, hz: number, level: number, length: number, type: OscillatorType = 'sine') => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(level, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + length);
      osc.connect(gain).connect(master);
      osc.start(at);
      osc.stop(at + length + 0.01);
    };

    // A count-in is one bar of plain beats in a lower, woodier voice. The pattern proper then starts on its accented first beat.
    let lead = live.current.countIn ? live.current.beats : 0;
    const leadBeats = lead;
    let beatAt = ctx.currentTime + 0.08;
    let length = 60 / live.current.bpm;
    let split = lead ? 1 : live.current.parts;
    let index = 0;
    let part = 0;
    let n = 0;
    const due: (Hit & { at: number })[] = [];
    // Schedule clicks slightly ahead on the audio clock so the pulse stays steady.
    // Subdivisions are placed from the start of their beat, so they cannot creep away from it.
    const tick = window.setInterval(() => {
      for (;;) {
        const at = beatAt + (part * length) / split;
        if (at >= ctx.currentTime + 0.12) break;
        if (part > 0) click(at, 784, 0.12, 0.035);
        else {
          if (lead) click(at, 660, 0.45, 0.06, 'triangle');
          else if (index === 0) click(at, 1568, 0.5, 0.06);
          else click(at, 1046, 0.3, 0.06);
          due.push({ at, n: n++, beat: index, beats: lead ? leadBeats : live.current.beats, countIn: lead > 0 });
        }
        if (++part < split) continue;
        // A change of tempo, beats or subdivision takes hold on the next beat.
        beatAt += length;
        part = 0;
        if (lead) index = --lead ? index + 1 : 0;
        else index = (index + 1) % live.current.beats;
        length = 60 / live.current.bpm;
        split = lead ? 1 : live.current.parts;
      }
    }, 25);
    // The lit beat is read off the audio clock on each frame, never off a timer of its own,
    // and waits for the output delay so the eye and the ear get it together.
    let frame = 0;
    const show = () => {
      const heard = ctx.currentTime - (ctx.outputLatency || 0);
      let latest: (Hit & { at: number }) | undefined;
      while (due.length && due[0].at <= heard) latest = due.shift();
      if (latest) {
        const shown = { n: latest.n, beat: latest.beat, beats: latest.beats, countIn: latest.countIn };
        setHit(shown);
        useStore.getState().setToolsBeat(shown);
      }
      frame = requestAnimationFrame(show);
    };
    frame = requestAnimationFrame(show);
    return () => {
      clearInterval(tick);
      cancelAnimationFrame(frame);
      output.current = null;
      setHit(null);
      useStore.getState().setToolsBeat(null);
      void ctx.close();
    };
  }, [running, markStarts]);

  useEffect(() => {
    const out = output.current;
    if (out) out.gain.gain.setTargetAtTime(silent ? 0 : 1, out.ctx.currentTime, 0.01);
  }, [silent]);

  const tap = () => {
    const tapped = tapTempo(taps.current, performance.now());
    taps.current = tapped.taps;
    if (tapped.bpm) setBpm(tapped.bpm);
  };

  const { updateSettings } = useStore.getState();
  return (
    <div className="tool">
      <BeatDots beats={sounding.beats} hit={hit} />
      <div className="tempo">
        <button className="icon-btn" aria-label="Slower" onClick={() => setBpm((b) => Math.max(TEMPO_MIN, b - 1))}>
          <Icon name="left" size={20} />
        </button>
        <output className="tempo-value" aria-live="off">
          {sounding.bpm}
          <small>{hit?.countIn ? `count-in, ${hit.beat + 1} of ${hit.beats}` : 'beats per minute'}</small>
        </output>
        <button className="icon-btn" aria-label="Faster" onClick={() => setBpm((b) => Math.min(TEMPO_MAX, b + 1))}>
          <Icon name="right" size={20} />
        </button>
      </div>
      <Slider min={TEMPO_MIN} max={TEMPO_MAX} value={sounding.bpm} aria-label="Tempo" onChange={(e) => setBpm(Number(e.currentTarget.value))} />
      <div className="tool-row">
        <label>
          Beats in a bar
          <select value={sounding.beats} onChange={(e) => setBeats(Number(e.currentTarget.value))}>
            {BAR_BEATS.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <button className="btn" onClick={tap}>
          Tap tempo
        </button>
      </div>
      <div className="tool-row">
        <label>
          Subdivide
          <select value={parts} onChange={(e) => setParts(Number(e.currentTarget.value))}>
            {SUBDIVISIONS.map(([n, name]) => (
              <option key={n} value={n}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button className={`btn${countIn ? ' is-on' : ''}`} aria-pressed={countIn} onClick={() => updateSettings({ countIn: !countIn })}>
          Count-in
        </button>
      </div>
      <div className="tool-row">
        <button className={`btn${silent ? ' is-on' : ''}`} aria-pressed={silent} onClick={() => updateSettings({ silentBeat: !silent })}>
          Silent
        </button>
        <button
          className="btn btn-primary tool-start"
          disabled={!AudioCtx}
          onClick={() => {
            setRunning(!running);
            // Stopped by hand, the mark it played from is no longer on.
            playTempo(null);
          }}
        >
          <Icon name={running ? 'stop' : 'play'} size={18} />
          {running ? 'Stop' : 'Start'}
        </button>
      </div>
    </div>
  );
}

/**
 * The beat alone, left on the page while the metronome runs behind a closed card, so it can be
 * followed with the bars hidden and the sound off. Touching it brings the card back.
 */
function BeatStrip() {
  const hit = useStore((s) => s.toolsBeat);
  return (
    <button className="beat-strip" aria-label="Metronome is running. Open metronome" onClick={() => useStore.getState().setToolsOpen(true)}>
      <Icon name="metronome" size={18} />
      <BeatDots beats={hit?.beats ?? 0} hit={hit} />
    </button>
  );
}

const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

/** Autocorrelation pitch detector; returns the fundamental in Hz, or null when it is too quiet or unclear. */
function detectPitch(buffer: Float32Array, sampleRate: number): number | null {
  const n = buffer.length;
  let rms = 0;
  for (let i = 0; i < n; i++) rms += buffer[i] * buffer[i];
  if (Math.sqrt(rms / n) < 0.012) return null;

  const minLag = Math.floor(sampleRate / 2400);
  const maxLag = Math.min(Math.floor(sampleRate / 55), n >> 1);
  const corr = new Float32Array(maxLag + 2);
  for (let lag = 0; lag <= maxLag + 1; lag++) {
    let sum = 0;
    for (let i = 0; i < n - lag; i++) sum += buffer[i] * buffer[i + lag];
    corr[lag] = sum;
  }
  // Skip the first downslope, then take the first strong peak.
  let lag = minLag;
  while (lag < maxLag && corr[lag] > corr[lag + 1]) lag++;
  let best = -1;
  let bestValue = 0;
  for (let i = lag; i <= maxLag; i++) {
    if (corr[i] > bestValue) {
      bestValue = corr[i];
      best = i;
    }
  }
  if (best <= 0 || bestValue < corr[0] * 0.5) return null;
  for (let i = lag; i < best; i++) {
    if (corr[i] > bestValue * 0.92 && corr[i] >= corr[i - 1] && corr[i] >= corr[i + 1]) {
      best = i;
      break;
    }
  }
  const a = corr[best - 1];
  const b = corr[best];
  const c = corr[best + 1];
  const shift = a + c - 2 * b ? (0.5 * (a - c)) / (a - 2 * b + c) : 0;
  return sampleRate / (best + shift);
}

function Tuner({ a4, setA4, open }: { a4: number; setA4(hz: number): void; open: boolean }) {
  const [listening, setListening] = useState(false);
  // The microphone is never left on behind a closed card.
  useEffect(() => {
    if (!open) setListening(false);
  }, [open]);
  const [reading, setReading] = useState<{ note: string; octave: number; cents: number; hz: number } | null>(null);
  const [problem, setProblem] = useState('');
  const a4Ref = useRef(a4);
  a4Ref.current = a4;

  useEffect(() => {
    if (!listening || !AudioCtx) return;
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer = 0;
    const ctx = new AudioCtx();
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      } catch {
        setProblem('The microphone is not available. Allow microphone access for this app, then try again.');
        setListening(false);
        return;
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buffer = new Float32Array(analyser.fftSize);
      let smooth: number | null = null;
      timer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(buffer);
        const hz = detectPitch(buffer, ctx.sampleRate);
        if (!hz) return;
        smooth = smooth && Math.abs(hz - smooth) / smooth < 0.03 ? smooth * 0.7 + hz * 0.3 : hz;
        const midi = 69 + 12 * Math.log2(smooth / a4Ref.current);
        const nearest = Math.round(midi);
        setReading({ note: NOTE_NAMES[((nearest % 12) + 12) % 12], octave: Math.floor(nearest / 12) - 1, cents: Math.round((midi - nearest) * 100), hz: smooth });
      }, 70);
    })();
    return () => {
      stopped = true;
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      void ctx.close();
      setReading(null);
    };
  }, [listening]);

  const cents = reading?.cents ?? 0;
  const inTune = reading && Math.abs(cents) <= 5;

  return (
    <div className="tool">
      <div className={`tuner-note${inTune ? ' in-tune' : ''}`}>
        {reading ? (
          <>
            {reading.note}
            <sub>{reading.octave}</sub>
          </>
        ) : (
          <span className="tuner-idle">{listening ? 'Play a note' : 'Tuner is off'}</span>
        )}
      </div>
      <div className="tuner-scale" aria-hidden="true">
        <span className="tuner-centre" />
        {reading && <span className={`tuner-needle${inTune ? ' in-tune' : ''}`} style={{ left: `${50 + Math.max(-50, Math.min(50, cents))}%` }} />}
      </div>
      <p className="tuner-read" aria-live="polite">
        {reading ? `${cents === 0 ? 'In tune' : cents > 0 ? `${cents} cents sharp` : `${-cents} cents flat`}, ${reading.hz.toFixed(1)} Hz` : problem || 'Shows the nearest note and how far off it is.'}
      </p>
      <div className="tool-row">
        <label>
          A =
          <select value={a4} onChange={(e) => setA4(Number(e.currentTarget.value))}>
            {[415, 430, 438, 439, 440, 441, 442, 443, 444, 446].map((hz) => (
              <option key={hz} value={hz}>
                {hz} Hz
              </option>
            ))}
          </select>
        </label>
        <button
          className="btn btn-primary"
          disabled={!AudioCtx || !navigator.mediaDevices}
          onClick={() => {
            setProblem('');
            setListening(!listening);
          }}
        >
          <Icon name={listening ? 'stop' : 'mic'} size={18} />
          {listening ? 'Stop' : 'Listen'}
        </button>
      </div>
    </div>
  );
}

const DRONE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

/** A held reference pitch on any note, tuned to the chosen A. Changing note or octave glides to it without a gap. */
function Drone({ a4, onPlaying }: { a4: number; onPlaying(on: boolean): void }) {
  const [note, setNote] = useState(9);
  const [octave, setOctave] = useState(3);
  const [playing, setPlaying] = useState(false);
  useEffect(() => onPlaying(playing), [playing]); // eslint-disable-line react-hooks/exhaustive-deps
  const [volume, setVolume] = useState(0.5);
  const [fifth, setFifth] = useState(false);
  const voice = useRef<{ ctx: AudioContext; root: OscillatorNode; top: OscillatorNode; topGain: GainNode; gain: GainNode } | null>(null);
  const midi = 12 * (octave + 1) + note;
  const hz = a4 * 2 ** ((midi - 69) / 12);

  useEffect(() => {
    if (!playing || !AudioCtx) return;
    const ctx = new AudioCtx();
    // Two detuned-free sawtooths through a soft low-pass: a warm, organ-like tone that is easy to tune against.
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;
    filter.Q.value = 0.4;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(0.16, ctx.currentTime, 0.08);
    filter.connect(gain).connect(ctx.destination);
    const root = ctx.createOscillator();
    root.type = 'sawtooth';
    const top = ctx.createOscillator();
    top.type = 'sawtooth';
    const topGain = ctx.createGain();
    topGain.gain.value = 0;
    root.connect(filter);
    top.connect(topGain).connect(filter);
    root.start();
    top.start();
    voice.current = { ctx, root, top, topGain, gain };
    return () => {
      voice.current = null;
      gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      setTimeout(() => void ctx.close(), 250);
    };
  }, [playing]);

  useEffect(() => {
    const v = voice.current;
    if (!v) return;
    const t = v.ctx.currentTime;
    v.root.frequency.setTargetAtTime(hz, t, 0.03);
    v.top.frequency.setTargetAtTime(hz * 1.5, t, 0.03);
    v.topGain.gain.setTargetAtTime(fifth ? 0.55 : 0, t, 0.05);
    v.gain.gain.setTargetAtTime(0.32 * volume, t, 0.05);
  }, [hz, fifth, volume, playing]);

  return (
    <div className="tool">
      <div className="drone-head">
        <span className="tuner-note">
          {DRONE_NAMES[note]}
          <sub>{octave}</sub>
        </span>
        <span className="drone-hz">{hz.toFixed(1)} Hz</span>
      </div>
      <div className="drone-notes" role="radiogroup" aria-label="Drone note">
        {DRONE_NAMES.map((n, i) => (
          <button key={n} role="radio" aria-checked={note === i} className={`drone-note${note === i ? ' is-on' : ''}${n.length > 1 ? ' is-accidental' : ''}`} onClick={() => setNote(i)}>
            {n}
          </button>
        ))}
      </div>
      <div className="tool-row">
        <label>
          Octave
          <select value={octave} onChange={(e) => setOctave(Number(e.currentTarget.value))}>
            {[1, 2, 3, 4, 5].map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
        <button className={`btn${fifth ? ' is-on' : ''}`} aria-pressed={fifth} onClick={() => setFifth(!fifth)}>
          Add the fifth
        </button>
      </div>
      <label className="slider-row drone-volume">
        <span>Volume</span>
        <Slider min={0.1} max={1} step={0.05} value={volume} onChange={(e) => setVolume(Number(e.currentTarget.value))} />
        <output>{Math.round(volume * 100)}%</output>
      </label>
      <button className="btn btn-primary btn-large" onClick={() => setPlaying(!playing)} disabled={!AudioCtx}>
        <Icon name={playing ? 'stop' : 'play'} size={18} />
        {playing ? 'Stop drone' : 'Play drone'}
      </button>
    </div>
  );
}

/**
 * The practice tools. Closing the card while the metronome or drone is sounding
 * only hides it (`open` false): the sound carries on, and the card comes back as it was.
 */
export function ToolsCard({ closing = false, open = true }: { closing?: boolean; open?: boolean }) {
  const { setToolsOpen, setToolsBusy } = useStore.getState();
  const [view, setView] = useState<'metronome' | 'tuner' | 'drone'>('metronome');
  // The reference pitch is a setting, so an orchestra's 442 is set once. The tuner and the drone share it.
  const a4 = useStore((s) => s.settings.tuningA);
  const setA4 = (tuningA: number) => useStore.getState().updateSettings({ tuningA });
  const [ticking, setTicking] = useState(false);
  const [droning, setDroning] = useState(false);
  useEffect(() => setToolsBusy(ticking || droning), [ticking, droning]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setToolsBusy(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  // On a narrow screen a message goes above the card, so the style sheet has to know how tall the card is with the tool that is showing.
  const cardRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const card = cardRef.current!;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty('--tools-height', `${card.offsetHeight}px`));
    observer.observe(card);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--tools-height');
    };
  }, []);
  return (
    <>
      <section className={`tools-card${closing ? ' is-closing' : ''}`} aria-label="Metronome and tuner" hidden={!open} ref={cardRef}>
        <div className="tools-head">
          <div className="segments" role="tablist">
            <button role="tab" aria-selected={view === 'metronome'} className={view === 'metronome' ? 'is-on' : ''} onClick={() => setView('metronome')}>
              Metronome
            </button>
            <button role="tab" aria-selected={view === 'tuner'} className={view === 'tuner' ? 'is-on' : ''} onClick={() => setView('tuner')}>
              Tuner
            </button>
            <button role="tab" aria-selected={view === 'drone'} className={view === 'drone' ? 'is-on' : ''} onClick={() => setView('drone')}>
              Drone
            </button>
          </div>
          <button className="icon-btn" aria-label="Close metronome and tuner" onClick={() => setToolsOpen(false)}>
            <Icon name="close" />
          </button>
        </div>
        {/* All stay mounted, so the metronome or drone keeps going while you look at another tab. */}
        <div hidden={view !== 'metronome'}>
          <Metronome onRunning={setTicking} />
        </div>
        <div hidden={view !== 'tuner'}>
          <Tuner a4={a4} setA4={setA4} open={open} />
        </div>
        <div hidden={view !== 'drone'}>
          <Drone a4={a4} onPlaying={setDroning} />
        </div>
      </section>
      {!open && ticking && <BeatStrip />}
    </>
  );
}
