import { useEffect, useRef, useState } from 'react';
import { cachedCover, loadCover } from '../covers';
import type { Score } from '../types';

/** The score's first page, drawn once it scrolls near view. Shows the title on blank paper until then. */
export function Cover({ score }: { score: Score }) {
  const rev = score.rev ?? 0;
  const ref = useRef<HTMLSpanElement>(null);
  const [drawn, setDrawn] = useState<{ key: string; url: string } | null>(null);
  const key = `${score.id}:${rev}`;
  const url = drawn?.key === key ? drawn.url : cachedCover(score.id, rev);

  useEffect(() => {
    if (cachedCover(score.id, rev)) return;
    let live = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        loadCover(score.id, rev)
          .then((u) => live && setDrawn({ key: `${score.id}:${rev}`, url: u }))
          .catch(() => {});
      },
      { rootMargin: '300px' },
    );
    observer.observe(ref.current!);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [score.id, rev]);

  return (
    <span ref={ref} className="cover">
      {url ? <img src={url} alt="" /> : <span className="cover-placeholder">{score.name}</span>}
    </span>
  );
}
