import { describe, expect, it } from 'vitest';
import { cardFor, isAppleTouch, isKept } from '../../src/kept';

describe('isAppleTouch', () => {
  const is = (userAgent: string, maxTouchPoints: number) => isAppleTouch({ userAgent, maxTouchPoints });
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
  it('knows an iPad that says it is a Mac by its touch screen', () => {
    expect(is(MAC, 5)).toBe(true);
    expect(is(MAC, 0)).toBe(false);
  });
  it('knows iPhones, and not Android or Windows', () => {
    expect(is('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/130.0 Mobile/15E148 Safari/604.1', 5)).toBe(true);
    expect(is('Mozilla/5.0 (Linux; Android 14; SM-X910) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36', 5)).toBe(false);
    expect(is('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36', 10)).toBe(false);
  });
});

describe('cardFor', () => {
  const tab = { installed: false, apple: false, offer: null, dismissed: false };
  it('waits for a score of the user’s own', () => {
    expect(cardFor({ ...tab, apple: true }, 0)).toBe(null);
    expect(cardFor({ ...tab, apple: true }, 1)).toBe('home-screen');
  });
  it('needs an offer from the browser anywhere but on iPad and iPhone', () => {
    expect(cardFor(tab, 3)).toBe(null);
    expect(cardFor({ ...tab, offer: {} }, 3)).toBe('install');
  });
  it('stays away once put away, and in the installed app', () => {
    for (const apple of [true, false]) {
      expect(cardFor({ ...tab, apple, offer: {}, dismissed: true }, 3)).toBe(null);
      expect(cardFor({ ...tab, apple, offer: {}, installed: true }, 3)).toBe(null);
    }
  });
});

describe('isKept', () => {
  it('goes by the Home Screen on iPad and iPhone, and by the browser’s promise elsewhere', () => {
    expect(isKept({ apple: true, installed: false, persisted: true })).toBe(false);
    expect(isKept({ apple: true, installed: true, persisted: false })).toBe(true);
    expect(isKept({ apple: false, installed: true, persisted: false })).toBe(false);
    expect(isKept({ apple: false, installed: false, persisted: true })).toBe(true);
  });
});
