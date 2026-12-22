import { useState } from 'react';
import { setValue } from '../db';
import { failureText } from '../failure';
import { forgetSession } from '../session';

/**
 * Shown when the app itself cannot be drawn. It leans on storage alone, never on the app's own state,
 * which may be what went wrong. Nothing here deletes a score or a marking.
 */
export function CrashScreen() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  const backUp = async () => {
    setBusy(true);
    setStatus('');
    try {
      const { backUpLibrary } = await import('../backup');
      const { count, saved } = await backUpLibrary();
      if (saved) {
        setStatus(`Backup ready: ${count} ${count === 1 ? 'score' : 'scores'}. Keep the file somewhere safe.`);
        await setValue('lastBackupAt', Date.now()).catch(() => {});
      }
    } catch (error) {
      setStatus(failureText(error, 'The backup could not be made. Check that the device has free space, reload, and try again.'));
    } finally {
      setBusy(false);
    }
  };

  /** Forget which scores were open, so the one that failed is not opened again. The scores themselves stay. */
  const toLibrary = async () => {
    await forgetSession().catch(() => {});
    location.reload();
  };

  return (
    <div className="crash" role="alert">
      <h1>Something went wrong</h1>
      <p>Volti could not show this screen. Your scores and markings are still saved on this device. If reloading does not help, go back to the library, and make a backup to be safe.</p>
      <div className="crash-actions">
        <button className="btn btn-primary btn-large" onClick={() => location.reload()}>
          Reload
        </button>
        <button className="btn btn-large" onClick={() => void toLibrary()}>
          Back to the library
        </button>
        <button className="btn btn-large" disabled={busy} onClick={() => void backUp()}>
          {busy ? 'Backing up…' : 'Back up my library'}
        </button>
      </div>
      <p className="crash-status" role="status">
        {status}
      </p>
    </div>
  );
}
