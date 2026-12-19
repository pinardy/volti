import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { Icon } from './Icon';
import { Slider } from './Slider';

type AudioContextCtor = typeof AudioContext;
const AudioCtx: AudioContextCtor | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;

function Metronome({ onRunning }: { onRunning(on: boolean): void }) {
  // Each score keeps its own tempo and beats. A score that has none yet carries on with what was last set.
  const scoreId = useStore((s) => s.activeId);
  const [bpm, setBpmState] = useState(() => useStore.getState().scores[scoreId ?? '']?.tempo ?? 80);
  const [beats, setBeatsState] = useState(() => useStore.getState().scores[scoreId ?? '']?.beats ?? 4);
  const [running, setRunning] = useState(false);
  useEffect(() => {
    const score = useStore.getState().scores[scoreId ?? ''];
    if (score?.tempo) setBpmState(score.tempo);
    if (score?.beats) setBeatsState(score.beats);
  }, [scoreId]);
  useEffect(() => onRunning(running), [running]); // eslint-disable-line react-hooks/exhaustive-deps

  // Only a change made by hand is saved to the score, a moment after the last one, so dragging the slider writes once.
  const saveTimer = useRef(0);
  const remember = (patch: { tempo?: number; beats?: number }) => {
    window.clearTimeout(saveTimer.current);
    const id = useStore.getState().activeId;
    if (id) saveTimer.current = window.setTimeout(() => useStore.getState().updateScore(id, { tempo: live.current.bpm, beats: live.current.beats, ...patch }), 400);
  };
  const setBpm = (next: number | ((bpm: number) => number)) => {
    const value = typeof next === 'function' ? next(live.current.bpm) : next;
    setBpmState(value);
    remember({ tempo: value });
  };
  const setBeats = (value: number) => {
    setBeatsState(value);
    remember({ beats: value });
  };
  const [beat, setBeat] = useState(-1);
  const live = useRef({ bpm, beats });
  live.current = { bpm, beats };
  const taps = useRef<number[]>([]);

  useEffect(() => {
    if (!running || !AudioCtx) return;
    const ctx = new AudioCtx();
    let next = ctx.currentTime + 0.08;
    let index = 0;
    const timers: number[] = [];
    // Schedule clicks slightly ahead on the audio clock so the pulse stays steady.
    const tick = window.setInterval(() => {
      while (next < ctx.currentTime + 0.12) {
        const accent = index === 0;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = accent ? 1568 : 1046;
        gain.gain.setValueAtTime(accent ? 0.5 : 0.3, next);
        gain.gain.exponentialRampToValueAtTime(0.001, next + 0.06);
        osc.connect(gain).connect(ctx.destination);
        osc.start(next);
        osc.stop(next + 0.07);
        const shown = index;
        timers.push(window.setTimeout(() => setBeat(shown), Math.max(0, (next - ctx.currentTime) * 1000)));
        next += 60 / live.current.bpm;
        index = (index + 1) % live.current.beats;
      }
    }, 25);
    return () => {
      clearInterval(tick);
      timers.forEach(clearTimeout);
      setBeat(-1);
      void ctx.close();
    };
  }, [running]);

  const tap = () => {
    const now = performance.now();
    const recent = [...taps.current.filter((t) => now - t < 2500), now].slice(-5);
    taps.current = recent;
    if (recent.length >= 2) {
      const interval = (recent[recent.length - 1] - recent[0]) / (recent.length - 1);
      setBpm(Math.max(30, Math.min(240, Math.round(60000 / interval))));
    }
  };

  return (
    <div className="tool">
      <div className="beats" aria-hidden="true">
        {Array.from({ length: beats }, (_, i) => (
          <span key={i} className={`beat${i === 0 ? ' beat-first' : ''}${i === beat ? ' is-on' : ''}`} />
        ))}
      </div>
      <div className="tempo">
        <button className="icon-btn" aria-label="Slower" onClick={() => setBpm((b) => Math.max(30, b - 1))}>
          <Icon name="left" size={20} />
        </button>
        <output className="tempo-value" aria-live="off">
          {bpm}
          <small>beats per minute</small>
        </output>
        <button className="icon-btn" aria-label="Faster" onClick={() => setBpm((b) => Math.min(240, b + 1))}>
          <Icon name="right" size={20} />
        </button>
      </div>
      <Slider min={30} max={240} value={bpm} aria-label="Tempo" onChange={(e) => setBpm(Number(e.currentTarget.value))} />
      <div className="tool-row">
        <label>
          Beats in a bar
          <select value={beats} onChange={(e) => setBeats(Number(e.currentTarget.value))}>
            {[1, 2, 3, 4, 5, 6, 7, 9, 12].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <button className="btn" onClick={tap}>
          Tap tempo
        </button>
        <button className="btn btn-primary" onClick={() => setRunning(!running)} disabled={!AudioCtx}>
          <Icon name={running ? 'stop' : 'play'} size={18} />
          {running ? 'Stop' : 'Start'}
        </button>
      </div>
    </div>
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
    (async () => {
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
  const [a4, setA4] = useState(440);
  const [ticking, setTicking] = useState(false);
  const [droning, setDroning] = useState(false);
  useEffect(() => setToolsBusy(ticking || droning), [ticking, droning]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setToolsBusy(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className={`tools-card${closing ? ' is-closing' : ''}`} aria-label="Metronome and tuner" hidden={!open}>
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
  );
}
