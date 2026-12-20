/**
 * Music stamps. Line stamps are polylines in a unit box (roughly -0.5..0.5,
 * multiplied by the stamp size); text stamps are short strings set in a font
 * that matches how they are engraved.
 */
export type StampFont = 'sans' | 'serif' | 'serif-italic';

export interface StampDef {
  kind: string;
  name: string;
  group: string;
  lines?: number[][];
  text?: string;
  font?: StampFont;
  /** Text size relative to the stamp size. */
  scale?: number;
}

function arc(cx: number, cy: number, r: number, from: number, to: number, steps = 18) {
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    out.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  return out;
}

const text = (kind: string, name: string, group: string, value: string, font: StampFont, scale = 1): StampDef => ({
  kind,
  name,
  group,
  text: value,
  font,
  scale,
});

export const STAMPS: StampDef[] = [
  { kind: 'downbow', name: 'Down-bow', group: 'Bowing', lines: [[-0.36, 0.4, -0.36, -0.38, 0.36, -0.38, 0.36, 0.4], [-0.36, -0.28, 0.36, -0.28]] },
  { kind: 'upbow', name: 'Up-bow', group: 'Bowing', lines: [[-0.3, -0.42, 0, 0.42, 0.3, -0.42]] },
  text('f0', 'Open string', 'Fingering', '0', 'sans', 0.9),
  text('f1', 'First finger', 'Fingering', '1', 'sans', 0.9),
  text('f2', 'Second finger', 'Fingering', '2', 'sans', 0.9),
  text('f3', 'Third finger', 'Fingering', '3', 'sans', 0.9),
  text('f4', 'Fourth finger', 'Fingering', '4', 'sans', 0.9),
  text('f5', 'Fifth finger', 'Fingering', '5', 'sans', 0.9),
  text('s1', 'String I', 'Fingering', 'I', 'serif', 0.9),
  text('s2', 'String II', 'Fingering', 'II', 'serif', 0.9),
  text('s3', 'String III', 'Fingering', 'III', 'serif', 0.9),
  text('s4', 'String IV', 'Fingering', 'IV', 'serif', 0.9),
  // Hands for a pianist, sticking for a percussionist.
  text('rh', 'Right hand', 'Hands and pedal', 'R', 'sans', 0.9),
  text('lh', 'Left hand', 'Hands and pedal', 'L', 'sans', 0.9),
  text('ped', 'Pedal down', 'Hands and pedal', 'Ped.', 'serif-italic', 1.05),
  { kind: 'pedup', name: 'Pedal up', group: 'Hands and pedal', lines: [[0, -0.32, 0, 0.32], [-0.28, -0.16, 0.28, 0.16], [-0.28, 0.16, 0.28, -0.16]] },
  { kind: 'pedchange', name: 'Change pedal', group: 'Hands and pedal', lines: [[-0.62, 0.24, -0.17, 0.24, 0, -0.26, 0.17, 0.24, 0.62, 0.24]] },
  text('pp', 'Pianissimo', 'Dynamics', 'pp', 'serif-italic', 1.15),
  text('p', 'Piano', 'Dynamics', 'p', 'serif-italic', 1.15),
  text('mp', 'Mezzo-piano', 'Dynamics', 'mp', 'serif-italic', 1.15),
  text('mf', 'Mezzo-forte', 'Dynamics', 'mf', 'serif-italic', 1.15),
  text('f', 'Forte', 'Dynamics', 'f', 'serif-italic', 1.15),
  text('ff', 'Fortissimo', 'Dynamics', 'ff', 'serif-italic', 1.15),
  text('sfz', 'Sforzando', 'Dynamics', 'sfz', 'serif-italic', 1.15),
  { kind: 'cresc', name: 'Crescendo', group: 'Dynamics', lines: [[1.1, -0.24, -1.1, 0, 1.1, 0.24]] },
  { kind: 'dim', name: 'Diminuendo', group: 'Dynamics', lines: [[-1.1, -0.24, 1.1, 0, -1.1, 0.24]] },
  { kind: 'accent', name: 'Accent', group: 'Articulation', lines: [[-0.4, -0.24, 0.4, 0, -0.4, 0.24]] },
  { kind: 'marcato', name: 'Marcato', group: 'Articulation', lines: [[-0.28, 0.32, 0, -0.32, 0.28, 0.32]] },
  // A ring and a dash across it, which the round stroke ends fill in to a solid dot.
  { kind: 'staccato', name: 'Staccato', group: 'Articulation', lines: [arc(0, 0, 0.08, 0, 360, 12), [-0.03, 0, 0.03, 0]] },
  { kind: 'tenuto', name: 'Tenuto', group: 'Articulation', lines: [[-0.36, 0, 0.36, 0]] },
  { kind: 'fermata', name: 'Fermata', group: 'Articulation', lines: [arc(0, 0.2, 0.46, 180, 360), arc(0, 0.12, 0.04, 0, 360, 8)] },
  { kind: 'breath', name: 'Breath mark', group: 'Articulation', lines: [[0.04, -0.4, 0.14, -0.22, 0.1, 0, -0.12, 0.3]] },
  { kind: 'caesura', name: 'Caesura', group: 'Articulation', lines: [[-0.22, 0.4, 0.02, -0.4], [0.02, 0.4, 0.26, -0.4]] },
  { kind: 'slur', name: 'Slur, or carry over without a breath', group: 'Articulation', lines: [arc(0, 0.78, 0.95, 227, 313)] },
  { kind: 'tremolo', name: 'Roll or tremolo', group: 'Articulation', lines: [[-0.26, -0.18, 0.26, -0.38], [-0.26, 0.1, 0.26, -0.1], [-0.26, 0.38, 0.26, 0.18]] },
  { kind: 'plus', name: 'Stopped, muted or closed', group: 'Articulation', lines: [[-0.28, 0, 0.28, 0], [0, -0.28, 0, 0.28]] },
  { kind: 'sharp', name: 'Sharp', group: 'Accidentals', lines: [[-0.12, -0.42, -0.12, 0.46], [0.12, -0.46, 0.12, 0.42], [-0.26, -0.1, 0.26, -0.22], [-0.26, 0.24, 0.26, 0.12]] },
  { kind: 'flat', name: 'Flat', group: 'Accidentals', lines: [[-0.16, -0.5, -0.16, 0.4, 0.06, 0.26, 0.18, 0.1, 0.16, -0.04, 0.04, -0.1, -0.16, 0.02]] },
  { kind: 'natural', name: 'Natural', group: 'Accidentals', lines: [[-0.13, -0.48, -0.13, 0.2, 0.13, 0.12], [0.13, 0.48, 0.13, -0.2, -0.13, -0.12]] },
  // Intonation, as wind players and singers pencil it over a note.
  { kind: 'pitchup', name: 'Tune higher', group: 'Accidentals', lines: [[0, 0.44, 0, -0.44], [-0.22, -0.2, 0, -0.44, 0.22, -0.2]] },
  { kind: 'pitchdown', name: 'Tune lower', group: 'Accidentals', lines: [[0, -0.44, 0, 0.44], [-0.22, 0.2, 0, 0.44, 0.22, 0.2]] },
  { kind: 'watch', name: 'Watch the conductor', group: 'Reminders', lines: [arc(-0.34, 0, 0.24, 0, 360, 20), arc(0.34, 0, 0.24, 0, 360, 20), [-0.1, 0, 0.1, 0]] },
  text('vs', 'Turn quickly', 'Reminders', 'V.S.', 'serif', 0.8),
  text('rit', 'Ritardando', 'Reminders', 'rit.', 'serif-italic', 0.9),
  text('atempo', 'A tempo', 'Reminders', 'a tempo', 'serif-italic', 0.9),
];

export const STAMP_BY_KIND: Record<string, StampDef> = Object.fromEntries(STAMPS.map((s) => [s.kind, s]));

export const STAMP_GROUPS = [...new Set(STAMPS.map((s) => s.group))];

export const stampStrokeWidth = (size: number) => size * 0.09;

export function stampFontCss(font: StampFont = 'sans') {
  if (font === 'sans') return { fontFamily: 'Helvetica, Arial, sans-serif', fontWeight: 700, fontStyle: 'normal' as const };
  return {
    fontFamily: '"Times New Roman", Times, serif',
    fontWeight: 700,
    fontStyle: font === 'serif-italic' ? ('italic' as const) : ('normal' as const),
  };
}

/** Half-width and half-height of a stamp, for hit-testing. */
export function stampExtent(kind: string, size: number) {
  const def = STAMP_BY_KIND[kind];
  if (!def) return { hw: size / 2, hh: size / 2 };
  if (def.text) return { hw: Math.max(size * 0.4, def.text.length * size * (def.scale ?? 1) * 0.3), hh: size * 0.5 };
  let hw = 0.3;
  let hh = 0.3;
  for (const line of def.lines ?? []) {
    for (let i = 0; i < line.length; i += 2) {
      hw = Math.max(hw, Math.abs(line[i]));
      hh = Math.max(hh, Math.abs(line[i + 1]));
    }
  }
  return { hw: hw * size, hh: hh * size };
}
