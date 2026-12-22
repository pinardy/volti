import { pickPdfs } from '../files';
import { usePaper } from '../paper';
import { openSample } from '../sample';
import { useStore } from '../store';
import { startTour } from '../tour';
import { reloadForUpdate, useUpdate } from '../update';
import { Cover } from './Cover';
import { InstallCard, InstallFirst } from './InstallCard';
import { showBackup } from './LibraryPanel';

const STAFF = (
  <svg viewBox="0 0 320 90" className="welcome-staff" aria-hidden="true">
    <g stroke="currentColor" strokeWidth="1.2" opacity="0.45">
      <path d="M0 25h320M0 35h320M0 45h320M0 55h320M0 65h320" />
    </g>
    <path d="M70 14c40-16 110-16 150 0" fill="none" stroke="var(--blue)" strokeWidth="3" strokeLinecap="round" />
    <path d="M252 2v14M252 2h16v14" fill="none" stroke="var(--red)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** The menu that offers a new version belongs to an open score, so without one it is offered here. */
function UpdateLine() {
  const ready = useUpdate((s) => s.ready);
  if (!ready) return null;
  return (
    <p className="welcome-update">
      A new version is ready.
      <button onClick={reloadForUpdate}>Update Volti</button>
    </p>
  );
}

/** Shown when no score is open: a first-run invitation, or the scores played most recently. */
export function Welcome() {
  const scores = useStore((s) => s.scores);
  const { setPanel, openScore } = useStore.getState();
  const paper = usePaper();
  const recent = Object.values(scores)
    .sort((a, b) => (b.openedAt ?? b.addedAt) - (a.openedAt ?? a.addedAt))
    .slice(0, 6);

  if (!recent.length) {
    return (
      <div className="welcome welcome-first">
        {STAFF}
        <h1>Nothing on the stand yet</h1>
        <p>Add your PDF parts and scores. Each one opens in its own tab, and everything is kept on this device so it works without a connection.</p>
        <div className="welcome-actions">
          <button className="btn btn-primary btn-large" onClick={pickPdfs}>
            Add PDFs
          </button>
          <button className="btn btn-large" onClick={() => void startTour()}>
            Take the tour
          </button>
          <button className="btn btn-large" onClick={() => void openSample()}>
            Try a sample score
          </button>
          <button className="btn btn-large" onClick={() => setPanel('scan')}>
            Scan paper music
          </button>
        </div>
        <UpdateLine />
        <InstallFirst />
        <button className="welcome-tips" onClick={() => setPanel('tips')}>
          Tips
        </button>
      </div>
    );
  }

  return (
    <div className={`welcome welcome-recent paper-${paper}`}>
      <h1>Back to the music</h1>
      <ul className="recent">
        {recent.map((score) => (
          <li key={score.id}>
            <button className="cover-main" onClick={() => openScore(score.id)}>
              <Cover score={score} />
              <span className="cover-title">{score.name}</span>
              {score.composer && <span className="cover-sub">{score.composer}</span>}
            </button>
          </li>
        ))}
      </ul>
      <div className="welcome-actions">
        <button className="btn btn-primary btn-large" onClick={() => setPanel('library')}>
          Open the library
        </button>
        <button className="btn btn-large" onClick={pickPdfs}>
          Add PDFs
        </button>
      </div>
      <UpdateLine />
      <InstallCard onBackUp={showBackup} />
    </div>
  );
}
