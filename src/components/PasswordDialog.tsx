import { typed } from '../forms';
import { useStore } from '../store';

/** Asked while a protected PDF is being added, or put in a score's place. */
export function PasswordDialog() {
  const ask = useStore((s) => s.passwordAsk);
  if (!ask) return null;
  return (
    <div className="dialog-wrap">
      <form
        // A wrong password starts the form afresh.
        key={String(ask.wrong) + ask.fileName}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Password needed"
        onSubmit={(e) => {
          e.preventDefault();
          const password = typed(e.currentTarget, 'password');
          if (password) ask.answer(password);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') ask.answer(null);
        }}
      >
        <h2>Password needed</h2>
        <p>“{ask.fileName}” is protected. Volti keeps an unlocked copy on this device, so it will not ask again. Exports and backups of it are unlocked too.</p>
        <input name="password" type="password" autoFocus autoComplete="off" aria-label="Password" aria-invalid={ask.wrong} placeholder="Password" />
        {ask.wrong && (
          <p className="dialog-error" role="alert">
            That password does not open it. Try again.
          </p>
        )}
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={() => ask.answer(null)}>
            {ask.decline}
          </button>
          <button className="btn btn-primary" type="submit">
            Unlock
          </button>
        </div>
      </form>
    </div>
  );
}
