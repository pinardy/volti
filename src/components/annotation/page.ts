import { rebase } from '../../merge';
import { useStore } from '../../store';
import { DEFAULT_LAYER, layersOf, scaleMarks, type Item } from '../../types';
import type { AnnotationContext, ScreenPoint, Spot } from './context';

/** Coordinates are saved to a hundredth of a point. */
export const round = (n: number) => Math.round(n * 100) / 100;

export const toPage = ({ svgRef, pt }: AnnotationContext, e: ScreenPoint): Spot => {
  const rect = svgRef.current!.getBoundingClientRect();
  return { x: ((e.clientX - rect.left) / rect.width) * pt.w, y: ((e.clientY - rect.top) / rect.height) * pt.h, perPx: pt.w / rect.width };
};

/**
 * Save the page from an edited list of the visible markings, keeping hidden ones as they are. `from` is the list
 * as it was when the edit began: markings may have come in since, from storage or from another window.
 */
export const commit = ({ scoreId, page, markScale, itemsRef, allRef }: AnnotationContext, edited: Item[], from = itemsRef.current) => {
  const visible = rebase(itemsRef.current, from, edited);
  const shownIds = new Set(itemsRef.current.map((i) => i.id));
  const kept = allRef.current.filter((i) => !shownIds.has(i.id));
  // Back to saved sizes: the marking size is applied only when drawing.
  const all = [...kept, ...scaleMarks(visible, 1 / markScale)];
  useStore.getState().commitItems(scoreId, page, all, allRef.current);
  // Keep the refs current before the next render: the side button can switch tools within one stroke.
  itemsRef.current = visible;
  allRef.current = all;
};

/** Put a new marking on the active layer, showing that layer if it was hidden. */
export const tag = <T extends Item>({ scoreId }: AnnotationContext, item: T): T => {
  const s = useStore.getState();
  const score = s.scores[scoreId];
  const layer = score?.activeLayer ?? DEFAULT_LAYER;
  if (score && layersOf(score).find((l) => l.id === layer)?.visible === false) s.setLayerVisible(scoreId, layer, true);
  return { ...item, layer };
};
