import { bounds, type Box } from '../../geometry';
import { loadDoc } from '../../pdf';
import { SEND_MS, sendBars } from '../../sendBars';
import { orderOf, pagesAfter } from '../../playOrder';
import { pageBeside, pageKey, useStore } from '../../store';
import { uid, type ImageItem, type Item } from '../../types';
import { isWhiteout, paintWhiteout } from '../../whiteout';
import type { AnnotationContext, GestureOf, Spot } from './context';
import { commit, tag } from './page';

/** A cut wider and taller than this share of the page is the whole page. */
const WHOLE = { w: 0.75, h: 0.88 };

/** How sharply a part of the page is drawn to be pasted, in pixels to a point. */
const pasteScale = (box: Box) => Math.max(1.5, Math.min(4, 1800 / Math.max(box.x1 - box.x0, box.y1 - box.y0)));

/** Draw a rectangle of the printed page, on white. Without a `scale` (pixels to a point) it is drawn sharply enough to paste. */
export async function drawPart(scoreId: string, page: number, box: Box, scale = pasteScale(box)): Promise<HTMLCanvasElement> {
  const pdfPage = await (await loadDoc(scoreId)).getPage(page);
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const viewport = pdfPage.getViewport({ scale });
  // This picture is shown at other sizes and on other screens. On a canvas that could be seen through, a browser smooths
  // text in grey; on a solid one, some computers smooth it with coloured edges that suit their own screen only.
  const canvasContext = canvas.getContext('2d');
  if (!canvasContext) throw new Error('The page could not be drawn.');
  await pdfPage.render({ canvas: null, canvasContext, viewport, transform: [1, 0, 0, 1, -box.x0 * scale, -box.y0 * scale] }).promise;
  return canvas;
}

/** Copy a rectangle of the printed page as a sharp picture, with what is whited out on it (among `items`) left blank. */
async function snipPage(scoreId: string, page: number, box: Box, items: Item[]): Promise<string> {
  const scale = pasteScale(box);
  const canvas = await drawPart(scoreId, page, box, scale);
  paintWhiteout(canvas, items, box, scale);
  const url = canvas.toDataURL('image/png');
  canvas.width = canvas.height = 0;
  return url;
}

export const startBox = (use: GestureOf<'snip'>['use'], p: Spot, pointerId: number): GestureOf<'snip'> => ({ kind: 'snip', use, pointerId, x0: p.x, y0: p.y, x1: p.x, y1: p.y });

export const moveBox = ({ setOverlay }: AnnotationContext, g: GestureOf<'snip'>, p: Spot) => {
  g.x1 = p.x;
  g.y1 = p.y;
  const x = Math.min(g.x0, g.x1);
  const y = Math.min(g.y0, g.y1);
  setOverlay({ kind: 'snip', d: `M${x} ${y}h${Math.abs(g.x1 - g.x0)}v${Math.abs(g.y1 - g.y0)}h${-Math.abs(g.x1 - g.x0)}Z` });
};

export const finishBox = (ctx: AnnotationContext, g: GestureOf<'snip'>) => {
  const box = { x0: Math.min(g.x0, g.x1), y0: Math.min(g.y0, g.y1), x1: Math.max(g.x0, g.x1), y1: Math.max(g.y0, g.y1) };
  if (box.x1 - box.x0 > 8 && box.y1 - box.y0 > 8) void (g.use === 'cut' ? finishCut(ctx, box) : g.use === 'carry' ? finishCarry(ctx, box) : finishSnip(ctx, box));
};

const finishSnip = async ({ scoreId, page, pt, itemsRef, svgRef }: AnnotationContext, box: Box) => {
  const s = useStore.getState();
  try {
    const src = await snipPage(scoreId, page, box, itemsRef.current);
    const image: ImageItem = { id: uid(), type: 'image', x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0, src };
    // Markings that sit inside the snipped area come along with it. White-out is in the picture already: pasted as a marking it would lie under the picture.
    const inside = itemsRef.current.filter((item) => {
      const b = bounds(item);
      return !isWhiteout(item) && b.x0 >= box.x0 && b.x1 <= box.x1 && b.y0 >= box.y0 && b.y1 <= box.y1;
    });
    s.setClipboard([image, ...inside], pageKey(scoreId, page));
    // The same bars can go to someone as a picture, with whatever is marked in the box, wholly inside it or not.
    const onScreen = (svgRef.current?.getBoundingClientRect().width ?? 0) / pt.w;
    const send = sendBars({ scoreId, page, pt, box, items: itemsRef.current, onScreen, sheet: drawPart });
    s.showToast('Copied. Paste the bars on another page, or send them as a picture.', { label: 'Send', run: send }, SEND_MS);
  } catch {
    s.showToast('That part of the page could not be copied.');
  }
};

/** Grey out a passage. A box over nearly the whole page cuts the page, so turning skips it. */
const finishCut = (ctx: AnnotationContext, drawn: Box) => {
  const { scoreId, page, pt, itemsRef } = ctx;
  const x0 = Math.max(0, drawn.x0);
  const y0 = Math.max(0, drawn.y0);
  const w = Math.min(pt.w, drawn.x1) - x0;
  const h = Math.min(pt.h, drawn.y1) - y0;
  if (w <= 0 || h <= 0) return;
  if (w > pt.w * WHOLE.w && h > pt.h * WHOLE.h) return useStore.getState().setPageCut(scoreId, page, true);
  commit(ctx, [...itemsRef.current, tag(ctx, { id: uid(), type: 'cut' as const, x: x0, y: y0, w, h })]);
};

/** Bring the boxed bars forward: they also show at the top of the next page, so the page can be turned before them. */
const finishCarry = (ctx: AnnotationContext, drawn: Box) => {
  const { scoreId, page, pt, itemsRef } = ctx;
  const s = useStore.getState();
  const score = s.scores[scoreId];
  const x = Math.max(0, drawn.x0);
  const y = Math.max(0, drawn.y0);
  const w = Math.min(pt.w, drawn.x1) - x;
  const h = Math.min(pt.h, drawn.y1) - y;
  if (!score || w <= 0 || h <= 0) return;
  // With a play order the next page is the next in that order, and where a repeat ends there are two.
  const order = orderOf(score);
  const after = order ? pagesAfter(order, page, score.cutPages) : [pageBeside(page, 1, score.pageCount, score.cutPages)].filter((p) => p !== null);
  const [next] = after;
  if (next === undefined) return s.showToast('There is no page after this one to bring these bars to.');
  commit(ctx, [...itemsRef.current, tag(ctx, { id: uid(), type: 'carry' as const, x, y, w, h })]);
  if (s.settings.layout === 'scroll') s.showToast('Saved. Bars brought forward show in the Turn pages layout, where there are pages to turn.');
  else if (after.length > 1) s.showToast(`These bars now also show at the top of pages ${after.slice(0, -1).join(', ')} and ${after[after.length - 1]}, whichever comes next. Turn before you reach them.`);
  else if (s.spread && next === page + 1 && page % 2 === 1) s.showToast(`Saved. Page ${next} is beside this one now. With one page on screen, these bars show at the top of it.`);
  else s.showToast(`These bars now also show at the top of page ${next}. Turn before you reach them.`);
};
