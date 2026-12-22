import { usePresence } from '../presence';
import { useStore } from '../store';
import type { Flag, Score } from '../types';
import { Icon } from './Icon';

const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Every spot flagged to practise, in this score and the others, to tick off as they are fixed. */
export function FlagsPanel() {
  const open = useStore((s) => s.panel === 'flags');
  const scores = useStore((s) => s.scores);
  const activeId = useStore((s) => s.activeId);
  const { setPanel, updateFlag, removeFlags, openFlag } = useStore.getState();
  const { mounted, closing } = usePresence(open);
  if (!mounted) return null;

  const pending = (score: Score) => (score.flags ?? []).filter((f) => !f.done).sort((a, b) => a.page - b.page || a.y - b.y);
  const newest = (score: Score) => Math.max(...(score.flags ?? []).map((f) => f.at));
  // This score first, then the ones flagged most lately.
  const flagged = Object.values(scores)
    .filter((s) => pending(s).length)
    .sort((a, b) => Number(b.id === activeId) - Number(a.id === activeId) || newest(b) - newest(a));
  const fixed = Object.values(scores)
    .flatMap((score) => (score.flags ?? []).filter((f) => f.done).map((flag) => ({ score, flag })))
    .sort((a, b) => b.flag.done! - a.flag.done!);

  const row = (score: Score, flag: Flag, sub: string) => (
    <li key={flag.id} className="row">
      <input
        type="checkbox"
        className="row-tick"
        checked={!!flag.done}
        aria-label={`${flag.text || `Page ${flag.page}`}: fixed`}
        onChange={() => updateFlag(score.id, flag.id, { done: flag.done ? undefined : Date.now() })}
      />
      <button className="row-main" onClick={() => openFlag(score.id, flag.id)}>
        <span className="row-title">{flag.text || `Page ${flag.page}`}</span>
        <span className="row-sub">{sub}</span>
      </button>
      <button className="icon-btn" aria-label="Remove flag" onClick={() => removeFlags(score.id, [flag.id])}>
        <Icon name="close" size={20} />
      </button>
    </li>
  );

  return (
    <div className={`presence${closing ? ' is-closing' : ''}`}>
      <div className="scrim" onClick={() => setPanel(null)} />
      <aside className="drawer drawer-right" aria-label="To practise">
        <div className="drawer-head">
          <h2>To practise</h2>
          <button className="icon-btn" aria-label="Close" onClick={() => setPanel(null)}>
            <Icon name="close" />
          </button>
        </div>
        <div className="drawer-body">
          <p className="empty">Press and hold a finger on the page to flag a spot that went wrong. Tick it here once it is fixed.</p>
          {flagged.map((score) => (
            <section key={score.id}>
              <h2 className="drawer-subhead">{score.name}</h2>
              <ul className="rows">{pending(score).map((flag) => row(score, flag, `${flag.text ? `Page ${flag.page}, ` : ''}${day(flag.at)}`))}</ul>
            </section>
          ))}
          {fixed.length > 0 && (
            <details className="flags-fixed">
              <summary>Fixed ({fixed.length})</summary>
              <ul className="rows">{fixed.map(({ score, flag }) => row(score, flag, `${score.name}, page ${flag.page}`))}</ul>
              <button className="btn" onClick={() => fixed.forEach(({ score }) => removeFlags(score.id, (score.flags ?? []).filter((f) => f.done).map((f) => f.id)))}>
                Remove all fixed
              </button>
            </details>
          )}
        </div>
      </aside>
    </div>
  );
}
