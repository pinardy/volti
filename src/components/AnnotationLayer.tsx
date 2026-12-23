import { memo, useEffect, useId, useMemo } from 'react';
import { carriesOn } from '../carry';
import { orderOf, pagesAfter } from '../playOrder';
import { unionBounds } from '../geometry';
import { canBeStamped } from '../ownStamps';
import { moveItem, pageKey, scaleItem, useStore } from '../store';
import { withDraft } from '../tempo';
import { layerOf, layersOf, scaleMarks, wholeCut, type Flag, type Item, type JumpLink, type Place } from '../types';
import { HoverMark } from './annotation/HoverMark';
import { DragOverlay, LiveStroke } from './annotation/LiveOverlay';
import { CarryTurn, FlagMarks, JumpLinks, PlaceTags } from './annotation/Marks';
import { PlaceNamer } from './annotation/PlaceNamer';
import { SelectionActions, SelectionBox } from './annotation/Selection';
import { TextEditor } from './annotation/TextEditor';
import { onPointerCancel, onPointerDown, onPointerLeave, onPointerMove, onPointerUp } from './annotation/pointer';
import { savePlace } from './annotation/targets';
import { commitEditor } from './annotation/text';
import { useAnnotationContext } from './annotation/useAnnotationContext';
import { CoverLayer, ItemView, isHighlight, isMain } from './Ink';
import { TempoMark } from './TempoMark';

const NO_ITEMS: Item[] = [];
const NO_LINKS: JumpLink[] = [];
const NO_HIDDEN: ReadonlySet<string> = new Set();
const NO_PLACES: Place[] = [];
const NO_FLAGS: Flag[] = [];
/** How wide the outline around white-out is, in CSS pixels at zoom 1. */
const COVER_EDGE_PX = 1;

interface Props {
  scoreId: string;
  page: number;
  pt: { w: number; h: number };
  /** CSS pixels per PDF point at zoom 1. */
  cssScale: number;
}

/** The markings on a page, and what the tools do to them. The gestures themselves are in annotation/, starting at pointer.ts. */
export const AnnotationLayer = memo(function AnnotationLayer({ scoreId, page, pt, cssScale }: Props) {
  const key = pageKey(scoreId, page);
  const allItems = useStore((s) => s.items[key]) ?? NO_ITEMS;
  // Markings on hidden layers are neither shown nor touched by any tool.
  const hiddenKey = useStore((s) => {
    const score = s.scores[scoreId];
    return score ? layersOf(score).filter((l) => !l.visible).map((l) => l.id).join('|') : '';
  });
  // Every tool works on the markings as shown, with stamps and text at this score's marking size.
  const markScale = useStore((s) => s.scores[scoreId]?.markScale ?? 1);
  const items = useMemo(() => {
    const hidden = new Set(hiddenKey ? hiddenKey.split('|') : []);
    return scaleMarks(hidden.size ? allItems.filter((i) => !hidden.has(layerOf(i))) : allItems, markScale);
  }, [allItems, hiddenKey, markScale]);
  const links = useStore((s) => s.scores[scoreId]?.links) ?? NO_LINKS;
  const places = useStore((s) => s.scores[scoreId]?.places) ?? NO_PLACES;
  const flags = useStore((s) => s.scores[scoreId]?.flags) ?? NO_FLAGS;
  const pageCut = useStore((s) => !!s.scores[scoreId]?.cutPages?.includes(page));
  const locked = useStore((s) => s.locked);
  const flash = useStore((s) => s.flash);
  const pendingLink = useStore((s) => s.pendingLink);
  const annotating = useStore((s) => s.annotating);
  const tool = useStore((s) => s.tool);
  const selection = useStore((s) => (s.selection && s.selection.scoreId === scoreId && s.selection.page === page ? s.selection : null));
  // White-out cannot be told from the paper. It is outlined while the tool in hand is one that paints it, erases it or moves it.
  const coverEdged = useStore((s) => s.annotating && (s.tool === 'whiteout' || s.tool === 'eraser' || s.tool === 'select' || s.penErasing));
  const liveId = useId();
  // A tempo mark shows what its card has for it while it is being set, and that the metronome plays from it.
  const tempoEdit = useStore((s) => (s.tempoEdit && s.tempoEdit.scoreId === scoreId && s.tempoEdit.page === page ? s.tempoEdit : null));
  const tempoPlaying = useStore((s) => (s.tempoPlaying && s.tempoPlaying.scoreId === scoreId && s.tempoPlaying.page === page ? s.tempoPlaying.id : null));

  // Load the page's markings, and load them again after a restore, import or layer delete clears them.
  const loaded = useStore((s) => key in s.items);
  useEffect(() => {
    if (!loaded) void useStore.getState().loadItems(scoreId, page);
  }, [scoreId, page, loaded]);

  const ctx = useAnnotationContext({ scoreId, page, pt, markScale, items, allItems, links, flags, annotating, tool });
  const { live, working, overlay, reach, transform, editor, placing, hovering } = ctx;

  // What to draw: the erased working copy while erasing, with any selection being moved or resized.
  let shown = (working ?? items).filter((item) => item.id !== editor?.id);
  if (transform) {
    shown = shown.map((item) =>
      transform.ids.includes(item.id) ? (transform.box ? scaleItem(item, transform.k, transform.box.x0, transform.box.y0) : moveItem(item, transform.dx, transform.dy)) : item,
    );
  }
  if (tempoEdit) shown = withDraft(shown, tempoEdit, useStore.getState().inkColor, markScale);
  const selected = selection ? shown.filter((i) => selection.ids.includes(i.id)) : NO_ITEMS;
  const selBox = unionBounds(selected);
  const whole = useMemo(() => wholeCut(pt.w, pt.h), [pt.w, pt.h]);
  // Where to turn: at the first of the bars that are brought forward. Only where the next page is not on screen anyway.
  const turnsHere = useStore((s) => {
    if (s.settings.layout !== 'pages') return false;
    if (!(s.spread && page % 2 === 1)) return true;
    // Unless a play order leads from this page to another than the one beside it.
    const score = s.scores[scoreId];
    const order = score?.playOrder ? orderOf(score) : null;
    return !!order && pagesAfter(order, page, score.cutPages).some((next) => next !== page + 1);
  });
  const [turnAt] = carriesOn(shown, NO_HIDDEN);
  const viewBox = `0 0 ${pt.w} ${pt.h}`;
  const flashing = flash && flash.scoreId === scoreId && flash.page === page ? flash : null;
  const pendingHere = pendingLink && pendingLink.scoreId === scoreId && pendingLink.page === page ? pendingLink : null;

  const liveCover = live?.tool === 'whiteout' ? live : null;

  return (
    <>
      {/* White-out lies under every other marking, whichever was made first. */}
      <CoverLayer items={shown} viewBox={viewBox} edge={coverEdged ? COVER_EDGE_PX / cssScale : 0} live={liveCover ? { id: liveId, width: liveCover.width } : undefined}>
        {liveCover && <LiveStroke live={liveCover} pathRef={ctx.liveRef} id={liveId} />}
      </CoverLayer>
      {/* Highlighter strokes sit in their own layer so they multiply with the page instead of covering the notes. */}
      <svg className="ink ink-highlight" viewBox={viewBox} aria-hidden="true">
        {shown.map((item) => (isHighlight(item) ? <ItemView key={item.id} item={item} /> : null))}
        {live?.tool === 'highlighter' && <LiveStroke live={live} pathRef={ctx.liveRef} />}
      </svg>
      <svg
        ref={ctx.svgRef}
        className={`ink ink-main${annotating ? ` ink-on tool-${tool}` : ''}${pendingLink ? ' ink-target' : ''}${turnsHere ? '' : ' no-carry'}`}
        viewBox={viewBox}
        onPointerDown={(e) => onPointerDown(ctx, e)}
        onPointerMove={(e) => onPointerMove(ctx, e)}
        onPointerUp={(e) => onPointerUp(ctx, e)}
        onPointerCancel={(e) => onPointerCancel(ctx, e)}
        onPointerLeave={(e) => onPointerLeave(ctx, e)}
        onContextMenu={(e) => e.preventDefault()}
        // After a tap with a finger or stylus the browser sends mouse events for it, which would take the keyboard from a box the tap has just opened.
        onMouseDown={(e) => {
          if (ctx.placeInput.current) e.preventDefault();
        }}
      >
        {shown.map((item) => (!isMain(item) ? null : item.type === 'tempo' ? <TempoMark key={item.id} item={item} live on={item.id === tempoPlaying} /> : <ItemView key={item.id} item={item} />))}
        {live?.tool === 'pen' && <LiveStroke live={live} pathRef={ctx.liveRef} />}
        {overlay && <DragOverlay overlay={overlay} />}
        {hovering && (
          <g ref={ctx.hoverRef} transform={ctx.hoverAt.current} className="hover-mark">
            <HoverMark markScale={markScale} />
          </g>
        )}
        {reach && <circle className="eraser-reach" cx={reach.x} cy={reach.y} r={reach.r} />}
        {selBox && <SelectionBox box={selBox} />}
        {pageCut && <ItemView item={whole} />}
        {turnAt && turnsHere && <CarryTurn at={turnAt} />}
        {annotating && tool === 'place' && <PlaceTags places={places} page={page} except={placing?.id} />}
        {!locked && <FlagMarks flags={flags} page={page} />}
        <JumpLinks links={links} page={page} />
        {pendingHere && <circle cx={pendingHere.x} cy={pendingHere.y} r={9} className="jump-pending" />}
        {flashing?.box && <rect key={flashing.at} x={flashing.x - 2} y={flashing.y - 2} width={flashing.box.w + 4} height={flashing.box.h + 4} rx={3} className="found" />}
        {flashing && !flashing.box && <circle key={flashing.at} cx={flashing.x} cy={flashing.y} r={14} className="jump-flash" />}
      </svg>
      {selBox && !transform && annotating && <SelectionActions box={selBox} pt={pt} stampable={selected.some(canBeStamped)} />}
      {placing && (
        <PlaceNamer
          key={placing.id}
          place={placing}
          pt={pt}
          inputRef={ctx.placeInput}
          onSave={() => savePlace(ctx)}
          onCancel={() => ctx.setPlacing(null)}
          onRemove={
            places.some((p) => p.id === placing.id)
              ? () => {
                  useStore.getState().putPlace(scoreId, { ...placing, label: '' });
                  ctx.setPlacing(null);
                }
              : undefined
          }
        />
      )}
      {editor && <TextEditor editor={editor} pt={pt} cssScale={cssScale} onCommit={(value) => commitEditor(ctx, value)} onCancel={() => ctx.setEditor(null)} />}
    </>
  );
});
