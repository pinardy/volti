import { create } from 'zustand';
import { openSample, samplePlaces, useSample } from './sample';
import { useStore } from './store';
import { partsFor, passes, type Seen, type TourStep } from './tourSteps';

/** The tour as it runs. What it asks, and when a step is passed, is in tourSteps.ts. */

type AppState = ReturnType<typeof useStore.getState>;

export function seen(s: AppState, id: string): Seen {
  const score = s.scores[id];
  const flash = s.flash?.scoreId === id ? s.flash : null;
  const place = flash && score?.places?.find((p) => p.page === flash.page && p.x === flash.x && p.y === flash.y);
  let carried = 0;
  for (let page = 1; page <= (score?.pageCount ?? 0); page++) for (const item of s.items[`${id}:${page}`] ?? []) if (item.type === 'carry') carried++;
  return {
    page: (s.positions[id]?.page ?? 1) + (s.positions[id]?.half ? 0.5 : 0),
    made: s.history[id]?.undo.length ?? 0,
    undone: s.history[id]?.redo.length ?? 0,
    carried,
    flags: score?.flags?.length ?? 0,
    landed: place?.label ?? null,
    landedAt: flash?.at ?? 0,
  };
}

export const useTour = create<{ step: TourStep | null; route: TourStep[][] }>(() => ({ step: null, route: partsFor(false) }));

let stopWatching: (() => void) | null = null;
let barsTimer: ReturnType<typeof setTimeout> | undefined;

export function endTour() {
  stopWatching?.();
  stopWatching = null;
  clearTimeout(barsTimer);
  useTour.setState({ step: null });
}

/** The bars hold the buttons the step is about. They are shown a moment later, as a turn or a jump has just hidden them. */
function showBarsSoon(step: TourStep) {
  clearTimeout(barsTimer);
  barsTimer = setTimeout(() => useTour.getState().step === step && useStore.getState().setBarsVisible(true), 350);
}

function enter(step: TourStep) {
  const app = useStore.getState();
  useTour.setState({ step });
  // The tools are put away where the step is about reading, so that it starts the same for everyone.
  if (step === 'goto' || step === 'see') app.setAnnotating(false);
  // The first step said what the first-run picture says.
  if (step === 'mark') app.dismissGestureHint();
  if (step === 'mark' || step === 'goto' || step === 'carry') showBarsSoon(step);
}

/** Open the sample and start the tour on it. Nothing happens when the sample cannot be had; `openSample` says why. */
export async function startTour() {
  endTour();
  useStore.getState().setPanel(null);
  await openSample();
  const id = useSample.getState().id;
  const app = useStore.getState();
  if (!id || app.activeId !== id || app.locked) return;
  // A sample from before it came with its letters marked.
  app.addPlaces(id, samplePlaces());
  app.setAnnotating(false);
  app.setPosition(id, { page: 1, half: false });
  app.setBarsVisible(true);
  const route = partsFor(app.settings.layout === 'scroll');
  const steps = route.flat();
  useTour.setState({ step: 'turn', route });

  stopWatching = useStore.subscribe((now, was) => {
    const { step } = useTour.getState();
    if (!step) return;
    // Another score, the sample deleted, or locked for a performance: the tour is over.
    if (now.activeId !== id || !now.scores[id] || now.locked) return endTour();
    if (passes(step, seen(was, id), seen(now, id))) enter(steps[steps.indexOf(step) + 1]);
  });
}
