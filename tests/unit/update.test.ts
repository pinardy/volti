import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LULL_MS } from '../../src/hints';
import { CHECK_EVERY_MS, LOOK_AGAIN_MS, createNotice, dueForCheck, isNewer } from '../../src/update';

describe('whether a newer version is ready', () => {
  const page = (script: string) => `<script type="module" src="./assets/${script}"></script>`;
  const window = { script: 'index-one.js' };

  it('is so when the next opening gets another version than the window runs', () => {
    expect(isNewer({ own: 'volti-1', newest: 'volti-2' }, window)).toBe(true);
    expect(isNewer({ own: 'volti-2', newest: 'volti-2' }, window)).toBe(false);
  });

  it('goes by the versions the worker noted rather than by the page, which two versions may share', () => {
    expect(isNewer({ own: 'volti-1', newest: 'volti-2' }, { ...window, newestPage: page('index-one.js') })).toBe(true);
    expect(isNewer({ own: 'volti-2', newest: 'volti-2' }, { ...window, newestPage: page('index-two.js') })).toBe(false);
  });

  it('goes by the newest page for a window whose version no worker noted', () => {
    expect(isNewer({ newest: 'volti-2' }, { ...window, newestPage: page('index-two.js') })).toBe(true);
    expect(isNewer({ newest: 'volti-2' }, { ...window, newestPage: page('index-one.js') })).toBe(false);
  });

  it('is not so for the first version put on a device, whose page is the one the window runs', () => {
    expect(isNewer({ newest: 'volti-1' }, { ...window, newestPage: page('index-one.js') })).toBe(false);
  });

  it('is not so when nothing tells', () => {
    expect(isNewer({ newest: 'volti-2' }, window)).toBe(false);
    expect(isNewer({ newest: 'volti-2' }, { script: null, newestPage: page('index-two.js') })).toBe(false);
  });
});

describe('asking the host for a new version', () => {
  it('is due an hour after the last time, and not before', () => {
    expect(dueForCheck(CHECK_EVERY_MS - 1, 0, true)).toBe(false);
    expect(dueForCheck(CHECK_EVERY_MS, 0, true)).toBe(true);
    expect(CHECK_EVERY_MS).toBe(60 * 60_000);
  });

  it('is never due offline', () => {
    expect(dueForCheck(10 * CHECK_EVERY_MS, 0, false)).toBe(false);
  });
});

describe('the notice that a version is ready', () => {
  function setUp() {
    const app = { free: true, shown: 0 };
    const shown = () => app.shown++;
    const notice = createNotice({ free: () => app.free, show: () => void shown() });
    return { app, notice };
  }
  const wait = (ms: number) => vi.advanceTimersByTime(ms);

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('comes soon after the version is ready when nothing is going on', () => {
    const { app, notice } = setUp();
    wait(60_000);
    expect(app.shown).toBe(0);
    notice.ready();
    expect(app.shown).toBe(0);
    wait(LOOK_AGAIN_MS);
    expect(app.shown).toBe(1);
  });

  it('waits for as long as something is in the way, an evening if need be', () => {
    const { app, notice } = setUp();
    app.free = false;
    notice.ready();
    wait(3 * 60 * 60_000);
    expect(app.shown).toBe(0);
    app.free = true;
    wait(LOOK_AGAIN_MS);
    expect(app.shown).toBe(1);
  });

  it('waits while a finger is down, and for a pause after the last touch or key', () => {
    const { app, notice } = setUp();
    notice.ready();
    notice.press(1, true);
    wait(20_000);
    expect(app.shown).toBe(0);
    notice.release(1);
    wait(LULL_MS - 1);
    notice.key();
    wait(LULL_MS - 1);
    expect(app.shown).toBe(0);
    wait(LOOK_AGAIN_MS);
    expect(app.shown).toBe(1);
  });

  it('is not held up by a finger whose lifting was missed', () => {
    const { app, notice } = setUp();
    notice.press(1, true);
    notice.press(2, false);
    notice.release(2);
    notice.press(3, true);
    notice.release(3);
    notice.ready();
    wait(LULL_MS + LOOK_AGAIN_MS);
    expect(app.shown).toBe(1);
  });

  it('is said once, however many versions follow', () => {
    const { app, notice } = setUp();
    notice.ready();
    notice.ready();
    wait(LOOK_AGAIN_MS);
    notice.ready();
    wait(60 * 60_000);
    expect(app.shown).toBe(1);
  });

  it('is not said once it is stopped', () => {
    const { app, notice } = setUp();
    notice.ready();
    notice.stop();
    wait(60_000);
    expect(app.shown).toBe(0);
  });
});
