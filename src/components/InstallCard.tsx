import { isKept } from '../kept';
import { dismissCard, install, useInstallCard, useKeeping } from '../keeping';
import { Icon } from './Icon';

/** Chrome and others on an iPad or iPhone keep things the way Safari does, under their own name. */
const browser = /CriOS|FxiOS|EdgiOS/.test(navigator.userAgent) ? 'This browser' : 'Safari';

/** Said once, beside the library: what makes it safer to keep music in Volti. */
export function InstallCard({ onBackUp }: { onBackUp(): void }) {
  const card = useInstallCard();
  if (!card) return null;
  if (card === 'install') {
    return (
      <section className="install-card" aria-label="Install Volti">
        <h3>Install Volti</h3>
        <p>It then opens like any other app, and the browser is less likely to clear your scores. Your library comes along as it is.</p>
        <div className="tool-row">
          <button
            className="btn btn-primary"
            onClick={() => {
              void install();
              dismissCard();
            }}
          >
            Install
          </button>
          <button className="btn" onClick={dismissCard}>
            No thanks
          </button>
        </div>
      </section>
    );
  }
  return (
    <section className="install-card" aria-label="Put Volti on the Home Screen">
      <h3>Put Volti on the Home Screen</h3>
      <p>{browser} may clear your scores if you do not open Volti for about a week. It does not do that to an app on the Home Screen.</p>
      <ol>
        <li>
          <strong>Back up first.</strong> The Home Screen app has a library of its own, which starts empty. The scores you have here do not appear there by themselves.
        </li>
        <li>Tap Share in the browser, then Add to Home Screen.</li>
        <li>Open Volti from the Home Screen, and restore the backup there: Library, then Backup.</li>
      </ol>
      <div className="tool-row">
        <button className="btn btn-primary" onClick={onBackUp}>
          Go to Backup
        </button>
        <button className="btn" onClick={dismissCard}>
          Do not show again
        </button>
      </div>
    </section>
  );
}

/** On an empty library: the best moment, as nothing has to be moved yet. */
export function InstallFirst() {
  const { apple, installed } = useKeeping();
  if (!apple || installed) return null;
  return (
    <p className="install-first">
      Before you add your music, put Volti on the Home Screen: tap Share in the browser, then Add to Home Screen, and open it from there. {browser} may clear what you add here if you do not open Volti for about a week.
    </p>
  );
}

/** Under Backup: whether the library stays on this device by itself, and what to do if not. */
export function KeptLine() {
  const keeping = useKeeping();
  const { apple, offer, persisted } = keeping;
  if (!apple && persisted === null) return null;
  if (isKept(keeping)) {
    return (
      <p className="kept-line is-kept">
        <Icon name="check" size={18} />
        <span>{apple ? 'This library is kept until you delete it, or remove Volti from the Home Screen.' : 'This library is kept until you delete it, or clear the browser’s data.'}</span>
      </p>
    );
  }
  return (
    <div className="kept-line">
      <Icon name="flag" size={18} />
      <div>
        {apple ? (
          <p>
            {browser} may clear this library if you do not open Volti for about a week. To prevent that, back up here, add Volti to the Home Screen (Share, then Add to Home Screen) and restore the backup there. The Home Screen app starts with an empty library of its own.
          </p>
        ) : (
          <p>This browser may clear this library, for example when the device runs short of space. {offer ? 'That is less likely once Volti is installed, and your library comes along as it is.' : 'Keep a recent backup.'}</p>
        )}
        {!apple && offer && (
          <button className="btn" onClick={() => void install()}>
            Install Volti
          </button>
        )}
      </div>
    </div>
  );
}
