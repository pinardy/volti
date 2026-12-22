import { describe, expect, it } from 'vitest';
import { STAMP_BY_KIND, STAMP_GROUPS, STAMPS, stampExtent } from '../../src/stamps';

describe('stamps', () => {
  it('each have a kind and a name of their own', () => {
    expect(new Set(STAMPS.map((s) => s.kind)).size).toBe(STAMPS.length);
    expect(new Set(STAMPS.map((s) => s.name)).size).toBe(STAMPS.length);
    for (const s of STAMPS) expect(STAMP_BY_KIND[s.kind]).toBe(s);
  });
  it('are either words or lines through at least two points', () => {
    for (const s of STAMPS) {
      expect(!!s.text, s.kind).toBe(!s.lines);
      for (const line of s.lines ?? []) {
        expect(line.length % 2, s.kind).toBe(0);
        expect(line.length, s.kind).toBeGreaterThanOrEqual(4);
      }
    }
  });
  it('are listed with those of their group together', () => {
    expect(STAMP_GROUPS.flatMap((g) => STAMPS.filter((s) => s.group === g))).toEqual(STAMPS);
  });
});

describe('the reach of a stamp', () => {
  it('covers all its lines, and grows with its size', () => {
    for (const s of STAMPS.filter((s) => s.lines)) {
      const { hw, hh } = stampExtent(s.kind, 20);
      for (const line of s.lines!) line.forEach((n, i) => expect(Math.abs(n * 20), s.kind).toBeLessThanOrEqual(i % 2 ? hh : hw));
      expect(stampExtent(s.kind, 40)).toEqual({ hw: hw * 2, hh: hh * 2 });
    }
  });
  it('is never too small to tap', () => expect(stampExtent('tenuto', 20)).toEqual({ hw: 0.36 * 20, hh: 0.3 * 20 }));
  it('is wider for longer words', () => expect(stampExtent('atempo', 20).hw).toBeGreaterThan(stampExtent('p', 20).hw));
  it('is a plain square for a stamp that is not known', () => expect(stampExtent('gone', 20)).toEqual({ hw: 10, hh: 10 }));
});
