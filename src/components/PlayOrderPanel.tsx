import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { usePaper } from '../paper';
import { MAX_STEPS, inWords, isPdfOrder, notPlayed, orderOf, pdfOrder, timeName } from '../playOrder';
import { usePresence } from '../presence';
import { guardScroll, startReorder } from '../reorder';
import { useStore } from '../store';
import { uid, type Score } from '../types';
import { Icon } from './Icon';
import { Thumb } from './Panels';

/** One time that a page is played. The key tells two times of the same page apart while they are moved about. */
interface Entry {
  key: string;
  page: number;
}

const entriesOf = (pages: readonly number[]): Entry[] => pages.map((page) => ({ key: uid(), page }));

/** "page 3", "pages 3 and 4", "pages 3, 4 and 7". */
function named(pages: number[]) {
  if (pages.length === 1) return `page ${pages[0]}`;
  return `pages ${pages.slice(0, -1).join(', ')} and ${pages[pages.length - 1]}`;
}

/**
 * The pages in the order they are played, as small pictures: a repeat is added by saying which pages come
 * again and after which, and each time a page is played can be moved or taken out. Every change is kept at
 * once, like the margins are. The rules are in playOrder.ts.
 */
function OrderEditor({ score }: { score: Score }) {
  const count = score.pageCount;
  const cut = score.cutPages ?? [];
  const here = useStore((s) => s.positions[score.id]?.page ?? 1);
  const pages = useMemo(() => [...(orderOf(score) ?? pdfOrder(count))], [score, count]);
  const [entries, setEntries] = useState(() => entriesOf(pages));
  const [picked, setPicked] = useState<string | null>(null);
  /** The orders before each change made here, to take the changes back one by one. */
  const [before, setBefore] = useState<number[][]>([]);
  const [first, setFirst] = useState(here);
  const [last, setLast] = useState(here);
  /** The step after which the repeat goes, once that has been chosen. Otherwise it goes straight after its own last page. */
  const [chosen, setChosen] = useState<number | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => guardScroll(gridRef.current!), []);

  // Changed in another window: show that. The changes made here cannot be taken back onto it.
  const stored = pages.join();
  useEffect(() => {
    setEntries((now) => (now.map((e) => e.page).join() === stored ? now : entriesOf(pages)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored]);

  const order = entries.map((e) => e.page);
  const apply = (next: Entry[], undoing = false) => {
    if (!next.length) return;
    if (!undoing) setBefore((list) => [...list, order]);
    setEntries(next);
    useStore.getState().setPlayOrder(score.id, next.map((e) => e.page));
  };

  /** Which time through each entry is, where its page comes more than once. */
  const seen = new Map<number, number>();
  const times = entries.map((e) => {
    seen.set(e.page, (seen.get(e.page) ?? 0) + 1);
    return seen.get(e.page)!;
  });
  const nameOf = (step: number) => `page ${order[step]}${seen.get(order[step])! > 1 ? ` (${timeName(times[step])})` : ''}`;

  // Straight after the last page of the repeat, the first time it comes. A page that is not played yet goes where it is in the PDF.
  let after = chosen !== null && chosen < entries.length ? chosen : order.indexOf(last);
  for (let page = last - 1; after < 0 && page >= 1; page--) after = order.lastIndexOf(page);
  const full = entries.length + Math.abs(last - first) + 1 > MAX_STEPS;

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (full) return;
    const [a, b] = [Math.min(first, last), Math.max(first, last)];
    const again = entriesOf(Array.from({ length: b - a + 1 }, (_, i) => a + i));
    apply([...entries.slice(0, after + 1), ...again, ...entries.slice(after + 1)]);
    setPicked(again[0].key);
    setChosen(null);
    // The grid may be long: bring what was added into sight.
    requestAnimationFrame(() => gridRef.current?.querySelector('.thumb.is-current')?.scrollIntoView({ block: 'nearest' }));
  };

  const at = picked ? entries.findIndex((e) => e.key === picked) : -1;
  const move = (dir: 1 | -1) => {
    const next = [...entries];
    [next[at], next[at + dir]] = [next[at + dir], next[at]];
    apply(next);
  };

  // Drag a page to another place: straight away with a mouse, after a press and hold with a finger, so a swipe still scrolls.
  const drag = (e: ReactPointerEvent<HTMLButtonElement>) =>
    startReorder(e, {
      item: e.currentTarget,
      container: e.currentTarget.parentElement!,
      selector: ':scope > .thumb',
      axis: 'grid',
      holdForTouch: true,
      onDrop: (from, to) => {
        const next = [...entries];
        next.splice(to, 0, ...next.splice(from, 1));
        apply(next);
      },
    });

  const asPdf = isPdfOrder(order, count);
  const left = notPlayed(order, count);
  const pageChoice = (from: number) =>
    Array.from({ length: count - from + 1 }, (_, i) => (
      <option key={from + i} value={from + i}>
        {from + i}
      </option>
    ));

  return (
    <>
      <div className="order-intro">
        <p className="order-words" role="status">
          {asPdf ? `Pages ${count > 1 ? `1–${count}` : '1'}, as in the PDF.` : `${order.length === 1 ? 'Page' : 'Pages'} ${inWords(order)}.`}
        </p>
        <p>Every turn forward goes to the next page in this order, so a repeat is a turn like any other. The PDF and your markings stay as they are.</p>
        {left.length > 0 && <p>Not played: {left.length > 6 ? `${left.length} pages` : named(left)}. To play one after all, add it as a repeat of that page alone.</p>}
        <p>In the Scroll layout the pages stay in the order of the PDF.</p>
      </div>
      <form className="page-tools order-repeat" aria-label="Add a repeat" onSubmit={add}>
        <label>
          Repeat pages
          <select
            aria-label="First page of the repeat"
            value={first}
            onChange={(e) => {
              const page = Number(e.currentTarget.value);
              setFirst(page);
              setLast(Math.max(page, last));
              setChosen(null);
            }}
          >
            {pageChoice(1)}
          </select>
        </label>
        <label>
          to
          <select
            aria-label="Last page of the repeat"
            value={last}
            onChange={(e) => {
              setLast(Number(e.currentTarget.value));
              setChosen(null);
            }}
          >
            {pageChoice(first)}
          </select>
        </label>
        <label>
          after
          <select aria-label="Where it is played again" value={after} onChange={(e) => setChosen(Number(e.currentTarget.value))}>
            <option value={-1}>the very start</option>
            {entries.map((e, step) => (
              <option key={e.key} value={step}>
                {nameOf(step)}
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn-primary" type="submit" disabled={full}>
          <Icon name="repeat" size={18} />
          Add repeat
        </button>
      </form>
      <div className="page-tools" role="toolbar" aria-label="Change the play order">
        <span className="page-tools-count">{at >= 0 ? `Selected: ${nameOf(at)}` : 'Tap a page to select it, drag to move it'}</span>
        <button className="btn" disabled={at <= 0} onClick={() => move(-1)}>
          <Icon name="left" size={18} />
          Earlier
        </button>
        <button className="btn" disabled={at < 0 || at >= entries.length - 1} onClick={() => move(1)}>
          Later
          <Icon name="right" size={18} />
        </button>
        <button
          className="btn"
          disabled={at < 0 || entries.length < 2}
          onClick={() => {
            apply(entries.filter((e) => e.key !== picked));
            setPicked(null);
          }}
        >
          <Icon name="trash" size={18} />
          Remove
        </button>
        <button
          className="btn"
          disabled={!before.length}
          onClick={() => {
            apply(entriesOf(before[before.length - 1]), true);
            setBefore(before.slice(0, -1));
            setPicked(null);
          }}
        >
          <Icon name="undo" size={18} />
          Undo
        </button>
        <button
          className="btn"
          disabled={asPdf}
          onClick={() => {
            apply(entriesOf(pdfOrder(count)));
            setPicked(null);
          }}
        >
          Back to the order of the PDF
        </button>
      </div>
      <div className="overview-grid order-grid" ref={gridRef}>
        {entries.map((e, step) => {
          const again = seen.get(e.page)! > 1;
          const isCut = cut.includes(e.page);
          // Where the music goes back, or the same page comes again.
          const back = step > 0 && e.page <= order[step - 1];
          return (
            <Thumb
              key={e.key}
              scoreId={score.id}
              page={e.page}
              current={picked === e.key}
              className={back ? 'goes-back' : undefined}
              note={isCut ? 'Cut' : again ? timeName(times[step]) : undefined}
              dim={isCut}
              label={`Page ${e.page}${again ? `, ${timeName(times[step])}` : ''}${isCut ? ', cut' : ''}`}
              onPick={() => setPicked(picked === e.key ? null : e.key)}
              onDragStart={drag}
            />
          );
        })}
      </div>
    </>
  );
}

/** "Play order", from the menu or the page overview. */
export function PlayOrderPanel() {
  const open = useStore((s) => s.panel === 'order');
  const score = useStore((s) => (s.activeId ? s.scores[s.activeId] : null));
  const paper = usePaper();
  const { mounted, closing } = usePresence(open && !!score);
  if (!mounted || !score) return null;
  return (
    <div className={`overview order-panel paper-${paper}${closing ? ' is-closing' : ''}`} role="dialog" aria-label={`Play order of ${score.name}`}>
      <div className="overview-head">
        <h2>Play order: {score.name}</h2>
        <button className="icon-btn" aria-label="Close play order" onClick={() => useStore.getState().setPanel(null)}>
          <Icon name="close" />
        </button>
      </div>
      <OrderEditor key={`${score.id}:${score.rev ?? 0}`} score={score} />
    </div>
  );
}
