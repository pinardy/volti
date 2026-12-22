import type { ReactNode } from 'react';
import { checkItems } from '../check';
import { pageKey, useStore } from '../store';
import { layerOf, layersOf, scaleMarks, wholeCut } from '../types';
import { ErrorBoundary } from './ErrorBoundary';
import { StaticInk } from './Ink';

interface Page {
  scoreId: string;
  page: number;
  pt: { w: number; h: number };
}

/** The markings that can still be drawn, to look at only, while a damaged one keeps the page from being marked. */
function SoundMarkings({ scoreId, page, pt }: Page) {
  const items = useStore((s) => s.items[pageKey(scoreId, page)]);
  const score = useStore((s) => s.scores[scoreId]);
  const hidden = new Set(layersOf(score ?? {}).filter((l) => !l.visible).map((l) => l.id));
  const shown = scaleMarks(checkItems(items).items.filter((i) => !hidden.has(layerOf(i))), score?.markScale ?? 1);
  return (
    <>
      <StaticInk items={score?.cutPages?.includes(page) ? [...shown, wholeCut(pt.w, pt.h)] : shown} w={pt.w} h={pt.h} />
      <p className="marks-failed" role="note">
        A marking here is damaged. It is kept, but this page cannot be marked.
      </p>
    </>
  );
}

/** Around the marking layer of a page: a damaged marking costs that page its markings at most, never the music. */
export function MarkingsGuard({ children, ...page }: Page & { children: ReactNode }) {
  const { scoreId } = page;
  const items = useStore((s) => s.items[pageKey(scoreId, page.page)]);
  const layers = useStore((s) => s.scores[scoreId]?.layers);
  // Another page, a restore, or hiding the layer the damaged marking is on may have put it right.
  return (
    <ErrorBoundary fallback={<SoundMarkings {...page} />} retryOn={[scoreId, page.page, items, layers]}>
      {children}
    </ErrorBoundary>
  );
}
