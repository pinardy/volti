import type { StoreApi } from 'zustand';
import type { ImportingSlice } from './importing';
import type { InterfaceSlice } from './interface';
import type { LandmarksSlice } from './landmarks';
import type { LayersSlice } from './layers';
import type { LibrarySlice } from './library';
import type { MarkingsSlice } from './markings';
import type { PenSlice } from './pen';
import type { ReadingSlice } from './reading';
import type { SetlistsSlice } from './setlists';
import type { TabsSlice } from './tabs';
import type { TempoSlice } from './tempo';
import type { createShared } from './shared';

export type State = LibrarySlice & ImportingSlice & SetlistsSlice & TabsSlice & ReadingSlice & LandmarksSlice & MarkingsSlice & LayersSlice & PenSlice & InterfaceSlice & TempoSlice;

export type Set = StoreApi<State>['setState'];
export type Get = StoreApi<State>['getState'];
/** One topic of the store: its state and actions. It reaches the other topics through `get`, never by importing them. */
export type Slice<T> = (set: Set, get: Get, shared: ReturnType<typeof createShared>) => T;
