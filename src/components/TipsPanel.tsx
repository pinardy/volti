import { usePresence } from '../presence';
import { useStore } from '../store';
import { Icon } from './Icon';

/** What the gestures and tools do, for finding the ones nobody would guess. */
export function TipsPanel() {
  const open = useStore((s) => s.panel === 'tips');
  const { setPanel } = useStore.getState();
  const { mounted, closing } = usePresence(open);
  if (!mounted) return null;
  return (
    <div className={`presence${closing ? ' is-closing' : ''}`}>
      <div className="scrim" onClick={() => setPanel(null)} />
      <aside className="drawer drawer-right" aria-label="Tips">
        <div className="drawer-head">
          <h2>Tips</h2>
          <button className="icon-btn" aria-label="Close" onClick={() => setPanel(null)}>
            <Icon name="close" />
          </button>
        </div>
      </aside>
    </div>
  );
}
