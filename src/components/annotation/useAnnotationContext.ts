import { useEffect, useRef, useState } from 'react';
import { gestures } from '../../gestures';
import { useStore } from '../../store';
import type { Item, Place } from '../../types';
import type { AnnotationContext, Editor, Gesture, Live, Overlay, PageInput, Transform } from './context';
import { dropGesture } from './pointer';

/** The refs, timers and passing state behind the gestures on one page. */
export function useAnnotationContext({ scoreId, page, pt, markScale, items, allItems, links, flags, annotating, tool }: PageInput): AnnotationContext {
  const svgRef = useRef<SVGSVGElement>(null);
  const liveRef = useRef<SVGPathElement>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const allRef = useRef(allItems);
  allRef.current = allItems;
  const linksRef = useRef(links);
  linksRef.current = links;
  const gesture = useRef<Gesture | null>(null);
  const press = useRef<{ pointerId: number; x: number; y: number; at: number } | null>(null);
  const closingEditor = useRef(false);
  const blockedTouch = useRef<{ pointerId: number; size: number } | null>(null);
  const flagged = useRef<number | null>(null);

  const [live, setLive] = useState<Live | null>(null);
  const [working, setWorking] = useState<Item[] | null>(null);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [reach, setReach] = useState<{ x: number; y: number; r: number } | null>(null);
  const [transform, setTransform] = useState<Transform | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [placing, setPlacing] = useState<Place | null>(null);
  const placeInput = useRef<HTMLInputElement>(null);
  const [hovering, setHovering] = useState(false);
  const hoverRef = useRef<SVGGElement>(null);
  const hoverAt = useRef('');

  // A two-finger pinch starting mid-stroke throws the stroke away.
  const dropRef = useRef<() => void>(() => {});
  useEffect(() => gestures.onCancelDrawing(() => dropRef.current()), []);

  const holdTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(holdTimer.current), []);
  const grabTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(grabTimer.current), []);
  const liveFrame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(liveFrame.current), []);

  useEffect(() => {
    if (!placing || (annotating && tool === 'place')) return;
    // Done, or another tool: keep what was typed, as a tap beside the box does. A suggestion nobody touched is let go.
    const label = placeInput.current?.value;
    if (label !== undefined && label !== placing.label) useStore.getState().putPlace(scoreId, { ...placing, label });
    setPlacing(null);
  }, [annotating, tool, placing, scoreId]);

  const flagTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(flagTimer.current), []);

  const ctx: AnnotationContext = {
    scoreId, page, pt, markScale, flags, annotating,
    svgRef, liveRef, itemsRef, allRef, linksRef,
    gesture, press, closingEditor, blockedTouch, flagged,
    holdTimer, grabTimer, flagTimer, liveFrame,
    live, setLive, working, setWorking, overlay, setOverlay, reach, setReach, transform, setTransform,
    editor, setEditor, placing, setPlacing, placeInput,
    hovering, setHovering, hoverRef, hoverAt,
  };
  dropRef.current = () => dropGesture(ctx);
  return ctx;
}
