import type { ReactNode } from 'react';
import { useStore } from '../store';
import { endTour, useTour } from '../tour';
import { TOUR_LETTER, type TourStep } from '../tourSteps';
import { Icon, type IconName } from './Icon';

/** A button as it looks in the bars, in the middle of a sentence. */
const Sign = ({ icon }: { icon: IconName }) => (
  <span className="tour-sign">
    <Icon name={icon} size={16} />
  </span>
);

interface Words {
  title: string;
  text: ReactNode;
}

function wordsFor(step: TourStep, { touch, narrow, spread, scrolling }: { touch: boolean; narrow: boolean; spread: boolean; scrolling: boolean }): Words {
  switch (step) {
    case 'turn':
      if (scrolling) return { title: 'Move through the score', text: `${touch ? 'Tap' : 'Click'} the right edge to scroll on, as far as the next page. The left edge scrolls back, and the middle hides or shows the bars.` };
      return {
        title: 'Turn the page',
        text: touch ? 'Tap the right edge of the page. The left edge turns back, and a tap in the middle hides or shows the bars.' : 'Click the right edge of the page, or press the right arrow key. A click in the middle hides or shows the bars.',
      };
    case 'mark':
      return {
        title: 'Mark something',
        text: (
          <>
            Tap <Sign icon="pen" /> at the top, then draw a circle round any note. A stylus can draw straight away.
          </>
        ),
      };
    case 'undo':
      return { title: 'Now take it back', text: touch ? 'Tap the page with two fingers. While the tools are showing, that undoes the last marking.' : 'Press Ctrl and Z (⌘ and Z on a Mac), or the undo arrow in the tools.' };
    case 'goto':
      return {
        title: `Go to letter ${TOUR_LETTER}`,
        text: (
          <>
            {narrow ? (
              <>
                Tap <Sign icon="more" /> at the top, then Go to a bar or letter, then {TOUR_LETTER}.
              </>
            ) : (
              <>
                Tap <Sign icon="goto" /> at the bottom, then {TOUR_LETTER}.
              </>
            )}{' '}
            The sample has its letters marked. In your own scores you mark them once.
          </>
        ),
      };
    case 'carry':
      return {
        title: 'Fix a bad page turn',
        text: (
          <>
            {spread ? 'Bars at the end of a page can be shown on the next one too.' : 'The last line of this page runs straight into the turn.'} Tap <Sign icon="pen" />, then <Sign icon="more" /> in the tools, then Turn early, and drag a box round {spread ? 'the last line of the right-hand page' : 'that line'}.
          </>
        ),
      };
    case 'see':
      return { title: 'Now turn the page', text: 'The bars you boxed are at the top of the next page as well, so you can turn early, at a rest, and read on.' };
    case 'flag':
      return { title: 'Flag a spot to practise', text: touch ? 'Press and hold a finger on any bar for a moment, as you would where something went wrong.' : 'Press and hold on any bar for a moment, as you would where something went wrong.' };
    case 'done':
      return {
        title: 'That is the tour',
        text: (
          <>
            Your flag is under <Sign icon="flag" /> To practise, to tick off once it is fixed. Tips lists every other gesture.
          </>
        ),
      };
  }
}

/** The tour's card: what to do now. It stays out of the way of where that is done. */
export function TourCard() {
  const step = useTour((s) => s.step);
  const route = useTour((s) => s.route);
  const spread = useStore((s) => s.spread);
  const scrolling = useStore((s) => s.settings.layout === 'scroll');
  if (!step) return null;
  const part = route.findIndex((steps) => steps.includes(step));
  const { title, text } = wordsFor(step, { touch: navigator.maxTouchPoints > 0, narrow: window.matchMedia('(max-width: 480px)').matches, spread, scrolling });
  // The bars brought forward are at the top of the page, so from then on the card is at the bottom.
  const low = step === 'flag' || step === 'done';
  return (
    <aside className={`tour-card${low ? ' is-low' : ''}`} aria-label="Tour" onPointerDown={(e) => e.stopPropagation()}>
      <div className="tour-words" key={step} role="status">
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
      <div className="tour-foot">
        <span className="tour-dots" role="img" aria-label={`Step ${part + 1} of ${route.length}`}>
          {route.map((steps, i) => (
            <i key={steps[0]} className={i < part || step === 'done' ? 'is-done' : i === part ? 'is-now' : ''} />
          ))}
        </span>
        {step === 'done' ? (
          <>
            <button
              className="btn"
              onClick={() => {
                endTour();
                useStore.getState().setPanel('tips');
              }}
            >
              See the tips
            </button>
            <button className="btn btn-primary" onClick={endTour}>
              Finish
            </button>
          </>
        ) : (
          <button className="btn tour-end" onClick={endTour}>
            End tour
          </button>
        )}
      </div>
    </aside>
  );
}
