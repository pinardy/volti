import { create } from 'zustand';
import * as db from '../db';
import { withoutLostStamps } from '../ownStamps';
import { rememberSession } from '../session';
import { isOver } from '../wayBack';
import { importingSlice } from './importing';
import { interfaceSlice } from './interface';
import { landmarksSlice } from './landmarks';
import { layersSlice } from './layers';
import { librarySlice } from './library';
import { markingsSlice } from './markings';
import { PEN_KEYS, STARTER_STAMPS, penSlice } from './pen';
import { carriedIn, readingSlice, withdrawOffer } from './reading';
import { setlistsSlice } from './setlists';
import { tabsSlice } from './tabs';
import { playingAfter, tempoSlice } from './tempo';
import { createShared, flushDeletes } from './shared';
import type { State } from './state';

export { moveItem, scaleItem } from '../geometry';
export * from '../tools';
export { titleFromFile } from '../titles';
export { pageBeside, pageKey, turned } from '../turning';
export type { ToastAction } from './interface';
export type { Selection } from './markings';
export { flushDeletes } from './shared';
export type { State } from './state';

export const useStore = create<State>((set, get) => {
  const shared = createShared(set, get);
  return {
    ...librarySlice(set, get, shared),
    ...importingSlice(set, get, shared),
    ...setlistsSlice(set, get, shared),
    ...tabsSlice(set, get, shared),
    ...readingSlice(set, get, shared),
    ...landmarksSlice(set, get, shared),
    ...markingsSlice(set, get, shared),
    ...layersSlice(set, get, shared),
    ...penSlice(set, get, shared),
    ...interfaceSlice(set, get, shared),
    ...tempoSlice(set, get, shared),
  };
});

/** Tells whether the last bars of a page are carried over to the next, for a score's pages whose markings are loaded (those on screen and next to them). */
export const carriedFrom = (scoreId: string) => carriedIn(useStore.getState, scoreId);

// Remember the pen between visits.
useStore.subscribe((state, previous) => {
  if (state.ready && PEN_KEYS.some((key) => state[key] !== previous[key])) {
    // Not worth a warning when it fails: it is saved with the next change.
    db.setValue('pen', Object.fromEntries(PEN_KEYS.map((key) => [key, state[key]]))).catch(() => {});
  }
});

// A stamp of your own that was removed, here or in another window, is no longer in hand or among the recent ones.
useStore.subscribe((state, previous) => {
  if (state.customStamps === previous.customStamps) return;
  const kept = withoutLostStamps(state.customStamps, state.stampKind, state.recentStamps, STARTER_STAMPS[0]);
  if (kept) useStore.setState(kept);
});

// Remember which tabs are open between visits, and where this window is in them.
useStore.subscribe((state, previous) => {
  if (!state.ready) return;
  const { tabs, activeId, positions } = state;
  const tabsChanged = tabs !== previous.tabs || activeId !== previous.activeId;
  if (tabsChanged || positions !== previous.positions) {
    const steps = Object.fromEntries(tabs.flatMap((id) => (positions[id]?.step === undefined ? [] : [[id, positions[id].step]])));
    rememberSession({ tabs, activeId, pages: Object.fromEntries(tabs.map((id) => [id, positions[id]?.page ?? 1])), steps }, tabsChanged);
  }
});

// What is selected belongs to the score on screen: otherwise Delete would reach a score that is out of sight.
useStore.subscribe(({ activeId, selection }) => {
  if (selection && selection.scoreId !== activeId) useStore.setState({ selection: null });
});

// An offer to carry on into the next score is made on the last page (or the first): it ends when another page or another score comes up.
useStore.subscribe((state, previous) => {
  const { offered } = state;
  if (!offered || offered !== previous.offered) return;
  const here = state.positions[offered.from];
  const before = previous.positions[offered.from];
  if (state.activeId !== offered.from || here?.page !== before?.page || here?.half !== before?.half || here?.step !== before?.step) withdrawOffer(useStore.setState, useStore.getState);
});

// The way back after a jump is on offer only for a while: see wayBack.ts for when it is over.
useStore.subscribe(({ wayBack, activeId, scores, positions, spread, locked }) => {
  if (!wayBack) return;
  const score = activeId ? scores[activeId] : undefined;
  if (isOver(wayBack, { activeId, rev: score?.rev ?? 0, position: (activeId && positions[activeId]) || { page: 1, half: false }, spread, locked })) useStore.setState({ wayBack: null });
});

// A tempo mark that is playing goes on only while it is on its page: see playingAfter.
useStore.subscribe((state, previous) => {
  const tempoPlaying = playingAfter(state, previous);
  if (tempoPlaying !== state.tempoPlaying) useStore.setState({ tempoPlaying });
});

// Leaving the page ends the chance to undo a deletion, so finish any that are waiting.
window.addEventListener('pagehide', flushDeletes);
