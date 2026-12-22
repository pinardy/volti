/**
 * The sample score, note by note. The tune is Beethoven's theme from the last movement of the
 * Ninth Symphony (1824, public domain), with its early F sharp into the last phrase. The
 * variations and the coda were written for Volti.
 *
 * Written much like ABC: c is the C above middle C, C the one below it, ^ _ = are accidentals
 * besides the key signature, a number is the length in quavers (1 if left out), z a rest,
 * - a tie, ( ) a slur, { } a triplet. Quavers written together are beamed together.
 * !p! and the like stand before their note: a dynamic, a fermata, or a hairpin from !<! or !>! to !.!
 */
export const SECTIONS = [
  {
    heading: 'Theme. Allegro moderato',
    key: '2s',
    meter: [4, 4],
    systems: [4, 4, 4, 4],
    bars: [
      '!mf!(f2 f2 g2 a2', 'a2 g2 f2 e2)', '(d2 d2 e2 f2', 'f3e e4)',
      '(f2 f2 g2 a2', 'a2 g2 f2 e2)', '(d2 d2 e2 f2', 'e3d d4)',
      '!p!(e2 e2 f2 d2)', '(e2 fg f2 d2)', '(e2 !<!fg f2 e2', 'd2 e2 !.!A2) !f!f2-',
      'f2 (f2 g2 a2', 'a2 g2 f2 e2)', '(d2 d2 e2 f2', 'e3d d4)',
    ],
  },
  {
    letter: 'A',
    heading: 'Variation I. Leggiero',
    // The page ends in the middle of running quavers, four bars after the last rest: a bad turn, on purpose.
    systems: [4, 4, 4, 'page', 4],
    bars: [
      '!p!(fefd) (gfad)', '(abga) (fgef)', '(dcdf) (edfa)', '(fgfe) e2 z2',
      '(fefd) (gfad)', '(abga) (fgef)', '(dcdf) (edfg)', '(efec) d2 z2',
      '!mf!eAeA fAdA', 'eAfg fAdA', '!<!eAfg fAeA', 'dAeA !.!A2 !f!f2-',
      '(fefd) (gfad)', '(abga) (fgef)', '(dcdf) (edfg)', '(efec) d2 z2',
    ],
  },
  {
    letter: 'B',
    heading: 'Variation II. Minore, espressivo',
    key: '1f',
    systems: [4, 4, 4, 4],
    bars: [
      '!p!(f4 g2 a2', 'a3g f2 e2)', '(d4 e2 f2', 'f3e e4)',
      '(f4 g2 a2', 'a2 ga f2 e2)', '(d2 ^cd e2 f2', 'e3d d4)',
      '!mp!(e4 f2 d2)', '(e2 fg f2 d2)', '(e2 !<!fg f2 e2', 'd2 e2 !.!A2) !mf!f2-',
      '(f4 g2 a2', '!>!a3b agfe)', '(d2 ^cd e2 !.!f2', '!p!e3d !fermata!d4)',
    ],
  },
  {
    letter: 'C',
    heading: 'Variation III. Tempo di valse',
    key: '2s',
    meter: [3, 4],
    systems: [6, 5, 5, 'page'],
    bars: [
      '!mf!f2 f2 (ga)', 'a2 g2 (fe)', 'd2 d2 (ef)', '(f2 e4)',
      '(fe) f2 (ga)', '(ab) g2 (fe)', '(dc) d2 (ef)', '(e2 d4)',
      '!p!e2 e2 (fd)', 'e2 (fg) (fd)', 'e2 !<!(fg) (fe)', 'd2 e2 !.!A2',
      '!f!f2 f2 (ga)', 'a2 g2 (fe)', '(dc) d2 (ef)', 'e2 d2 z2',
    ],
  },
  {
    letter: 'D',
    heading: 'Variation IV. Vivace',
    meter: [4, 4],
    systems: [3, 3, 3, 3, 4],
    bars: [
      '!f!{fdA} {faf} {gec} {afd}', '{afd} {gec} {fdA} {ecA}', '{dAF} {dfd} {ecA} {fdA}', '{faf} {ecA} e4',
      '{fdA} {faf} {gec} {afd}', '{afd} {gec} {fdA} {ecA}', '{dAF} {dfd} {ecA} {fdA}', '{eae} {cAc} d4',
      '!p!{ecA} {eae} {fdA} {dfd}', '{ecA} {fga} {fdA} {dAF}', '!<!{ecA} {fga} {fdA} {ecA}', '{dAF} {ecA} !.!A2 !f!f2-',
      '{fdA} {faf} {gec} {afd}', '{afd} {gec} {fdA} {ecA}', '{dAF} {dfd} {ecA} {fdA}', '{eae} {cAc} d4',
    ],
  },
  {
    letter: 'E',
    heading: 'Coda',
    systems: [4, 4],
    bars: [
      '!p!(d2 d2 e2 f2', 'e3d d4)', '(d2 d2 e2 f2', 'e3d d2) z2',
      '!<!(ABcd efga)', '!.!!ff!b2 a2 g2 e2', 'd2 A2 F2 A2', '!fermata!d8',
    ],
  },
];
