import { create } from 'zustand';
import { LULL_MS } from './hints';

/**
 * A new version is fetched in the background and runs from the next opening (see sw.template.js).
 * Here a window finds out that one is ready, says so once when nothing is in the way, and can start again as it.
 * A window left open for days also asks now and then whether there is one.
 */

/** A newer version than this window runs is stored and ready. The menu and the welcome screen offer it for as long as it waits. */
export const useUpdate = create<{ ready: boolean }>(() => ({ ready: false }));

export const UPDATE_TEXT = 'A new version of Volti is ready.';

/** What the service worker answers a window that asks. */
export interface Versions {
  /** The cache of the version the window runs. Unknown if the worker that opened it kept no note of that. */
  own?: string;
  /** The cache of the version the next opening gets. */
  newest: string;
}

/** What a window knows of itself. */
export interface Running {
  /** The file name of the script that index.html started it with. */
  script: string | null;
  /** The index.html of the newest version, read only when the worker cannot tell which version the window runs. */
  newestPage?: string;
}

/** Whether the next opening would run another version than this window does. */
export function isNewer({ own, newest }: Versions, { script, newestPage }: Running) {
  if (own) return own !== newest;
  // No worker noted the version: Volti was put on the device just now, or the window is from before versions were noted.
  // Then the newest page tells, by starting another script. The first version stored starts this one, so it is no update.
  return !!script && newestPage !== undefined && !newestPage.includes(script);
}

/** A window left open asks for a new version when it is looked at again, but not more often than this. */
export const CHECK_EVERY_MS = 60 * 60_000;

/** Whether to ask the host for a new version now. Offline there is nobody to ask. */
export const dueForCheck = (now: number, checkedAt: number, online: boolean) => online && now - checkedAt >= CHECK_EVERY_MS;

/** How often to look whether the moment has come. Under the performance lock that may take a concert. */
export const LOOK_AGAIN_MS = 1000;

/** What the notice needs to know of the app. */
export interface NoticeHost {
  /** Nothing is in the way: not locked, not marking, no panel, no other message. */
  free(): boolean;
  show(): void;
}

/** Says that a version is ready: once, and only when nothing has touched the screen for a while and nothing is in the way. */
export function createNotice(host: NoticeHost) {
  const pressed = new Set<number>();
  let touchedAt = -Infinity;
  let said = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const look = () => {
    timer = setTimeout(() => {
      timer = undefined;
      if (!pressed.size && Date.now() - touchedAt >= LULL_MS && host.free()) {
        said = true;
        host.show();
      } else look();
    }, LOOK_AGAIN_MS);
  };

  return {
    /** A version is ready. Another one after that is not said again: the first is still on offer. */
    ready() {
      if (!said && timer === undefined) look();
    },
    press(pointerId: number, primary: boolean) {
      // Should the end of an earlier press have been missed, a new first finger shows that it is over.
      if (primary) pressed.clear();
      pressed.add(pointerId);
      touchedAt = Date.now();
    },
    release(pointerId: number) {
      pressed.delete(pointerId);
      touchedAt = Date.now();
    },
    /** A key or a pedal, which turns pages as a finger does. */
    key() {
      touchedAt = Date.now();
    },
    stop: () => clearTimeout(timer),
  };
}

/** Ask the worker that serves this window. One from before this question never answers. */
const askVersions = (worker: ServiceWorker) =>
  new Promise<Versions>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e: MessageEvent<Versions>) => resolve(e.data);
    worker.postMessage({ volti: 'versions' }, [port2]);
  });

/** Watch for a new version. Returns how to stop. */
export function startUpdates(host: NoticeHost) {
  if (!('serviceWorker' in navigator)) return () => {};
  const workers = navigator.serviceWorker;
  const notice = createNotice(host);
  // The browser looked for a new version as this window opened.
  let checkedAt = Date.now();

  const compare = async () => {
    const worker = workers.controller;
    if (!worker || useUpdate.getState().ready) return;
    const versions = await askVersions(worker);
    const script = document.querySelector('script[type="module"][src]')?.getAttribute('src')?.split('/').pop() ?? null;
    const page = versions.own ? undefined : await caches.match(new URL('index.html', location.href).href, { cacheName: versions.newest, ignoreVary: true });
    if (!isNewer(versions, { script, newestPage: await page?.text() })) return;
    useUpdate.setState({ ready: true });
    notice.ready();
  };
  // A worker takes over once its version is stored whole, and from then on it opens every window.
  const changed = () => void compare().catch(() => {});
  workers.addEventListener('controllerchange', changed);
  // It may have done so while this window was still starting.
  changed();

  const visible = () => {
    if (document.visibilityState !== 'visible' || !dueForCheck(Date.now(), checkedAt, navigator.onLine)) return;
    checkedAt = Date.now();
    // No connection after all, or the host is down: the next look will do.
    void workers
      .getRegistration()
      .then((registration) => registration?.update())
      .catch(() => {});
  };
  document.addEventListener('visibilitychange', visible);

  const down = (e: PointerEvent) => notice.press(e.pointerId, e.isPrimary);
  const up = (e: PointerEvent) => notice.release(e.pointerId);
  window.addEventListener('pointerdown', down, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  window.addEventListener('keydown', notice.key, true);
  return () => {
    notice.stop();
    workers.removeEventListener('controllerchange', changed);
    document.removeEventListener('visibilitychange', visible);
    window.removeEventListener('pointerdown', down, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
    window.removeEventListener('keydown', notice.key, true);
  };
}

/**
 * Start again as the new version. Markings on their way to storage are written down as the page goes and stored
 * at the start (see unsaved.ts), and the tabs and pages come back as after any reload.
 */
export function reloadForUpdate() {
  // Words being typed are kept when their field is left, and a tap on a button does not always leave it.
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  location.reload();
}
