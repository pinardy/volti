import * as db from '../db';
import { DEFAULT_LAYER, layerOf, layersOf, uid, type Item, type Layer } from '../types';
import { without } from './shared';
import type { Slice } from './state';

export interface LayersSlice {
  setActiveLayer(scoreId: string, id: string): void;
  setLayerVisible(scoreId: string, id: string, visible: boolean): void;
  addLayer(scoreId: string, name: string): string;
  renameLayer(scoreId: string, id: string, name: string): void;
  /** Delete a layer and every marking on it. */
  removeLayer(scoreId: string, id: string): Promise<void>;
}

export const layersSlice: Slice<LayersSlice> = (set, get, { keeper, saveScore }) => ({
  setActiveLayer(scoreId, id) {
    const score = get().scores[scoreId];
    if (!score) return;
    saveScore(scoreId, { activeLayer: id, layers: layersOf(score).map((l) => (l.id === id ? { ...l, visible: true } : l)) });
  },

  setLayerVisible(scoreId, id, visible) {
    const score = get().scores[scoreId];
    if (!score) return;
    saveScore(scoreId, { layers: layersOf(score).map((l) => (l.id === id ? { ...l, visible } : l)) });
    set({ selection: null });
  },

  addLayer(scoreId, name) {
    const score = get().scores[scoreId];
    const layer: Layer = { id: uid(), name: name.trim() || 'New layer', visible: true };
    if (score) saveScore(scoreId, { layers: [...layersOf(score), layer] });
    return layer.id;
  },

  renameLayer(scoreId, id, name) {
    const score = get().scores[scoreId];
    if (score && name.trim()) saveScore(scoreId, { layers: layersOf(score).map((l) => (l.id === id ? { ...l, name: name.trim() } : l)) });
  },

  async removeLayer(scoreId, id) {
    if (!get().scores[scoreId] || id === DEFAULT_LAYER) return;
    const strip = (page: number, items: Item[]) => {
      const kept = items.filter((i) => layerOf(i) !== id);
      if (kept.length < items.length) keeper.savePage(scoreId, page, items, kept);
      return kept.length < items.length ? kept : items;
    };
    // The pages not read yet, then those on screen, with what has not been stored yet.
    const records = await db.getAllItems(scoreId);
    const score = get().scores[scoreId];
    if (!score) return;
    for (const r of records) if (!keeper.isLoaded(scoreId, r.page)) strip(r.page, r.items);
    const items = Object.fromEntries(Object.entries(get().items).map(([k, v]) => [k, k.startsWith(`${scoreId}:`) ? strip(Number(k.slice(scoreId.length + 1)), v) : v]));
    saveScore(scoreId, {
      layers: layersOf(score).filter((l) => l.id !== id),
      activeLayer: score.activeLayer === id ? DEFAULT_LAYER : score.activeLayer,
    });
    set((s) => ({ items, history: without(s.history, scoreId), selection: null }));
  },
});
