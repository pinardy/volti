import { useState } from 'react';
import { typed } from '../forms';
import { pickFile } from '../files';
import { importMarkings, shareMarkings } from '../markings';
import { usePresence } from '../presence';
import { useStore } from '../store';
import { DEFAULT_LAYER, layersOf } from '../types';
import { Icon } from './Icon';
import { DeleteButton } from './LibraryPanel';

export function LayersPanel() {
  const open = useStore((s) => s.panel === 'layers');
  const score = useStore((s) => (s.activeId ? s.scores[s.activeId] : null));
  const { setPanel, setActiveLayer, setLayerVisible, addLayer, renameLayer, removeLayer, showToast } = useStore.getState();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const { mounted, closing } = usePresence(open && !!score);
  if (!mounted || !score) return null;

  const layers = layersOf(score);
  const active = score.activeLayer ?? DEFAULT_LAYER;

  return (
    <div className={`presence${closing ? ' is-closing' : ''}`}>
      <div className="scrim" onClick={() => setPanel(null)} />
      <aside className="drawer drawer-right" aria-label="Layers">
        <div className="drawer-head">
          <h2>Layers</h2>
          <button className="icon-btn" aria-label="Close layers" onClick={() => setPanel(null)}>
            <Icon name="close" />
          </button>
        </div>
        <div className="drawer-body">
          <p className="empty">New markings go on the layer marked as current. Hidden layers are not shown, edited, exported or shared.</p>
          <ul className="rows">
            {layers.map((layer) => (
              <li key={layer.id} className="row layer-row">
                <button
                  className={`icon-btn layer-eye${layer.visible ? ' is-on' : ''}`}
                  role="switch"
                  aria-checked={layer.visible}
                  aria-label={`Show ${layer.name}`}
                  onClick={() => setLayerVisible(score.id, layer.id, !layer.visible)}
                >
                  <Icon name={layer.visible ? 'eye' : 'eyeOff'} size={20} />
                </button>
                {renaming === layer.id ? (
                  <form
                    className="inline-form row-rename"
                    onSubmit={(e) => {
                      e.preventDefault();
                      renameLayer(score.id, layer.id, typed(e.currentTarget, 'name'));
                      setRenaming(null);
                    }}
                  >
                    <input name="name" autoFocus defaultValue={layer.name} aria-label={`New name for ${layer.name}`} />
                    <button className="btn btn-primary" type="submit">
                      Save
                    </button>
                  </form>
                ) : (
                  <>
                    <button
                      className="row-main"
                      role="radio"
                      aria-checked={active === layer.id}
                      aria-label={`Draw on ${layer.name}`}
                      onClick={() => setActiveLayer(score.id, layer.id)}
                    >
                      <span className="row-title">{layer.name}</span>
                      <span className="row-sub">{active === layer.id ? 'Current: new markings go here' : layer.visible ? 'Shown' : 'Hidden'}</span>
                    </button>
                    <button className="icon-btn" aria-label={`Rename ${layer.name}`} onClick={() => setRenaming(layer.id)}>
                      <Icon name="rename" size={20} />
                    </button>
                    {layer.id !== DEFAULT_LAYER && <DeleteButton label={`Delete ${layer.name} and its markings`} onDelete={() => void removeLayer(score.id, layer.id)} />}
                  </>
                )}
              </li>
            ))}
          </ul>
          <form
            className="inline-form layer-add"
            onSubmit={(e) => {
              e.preventDefault();
              const id = addLayer(score.id, newName);
              setActiveLayer(score.id, id);
              setNewName('');
            }}
          >
            <input value={newName} onChange={(e) => setNewName(e.currentTarget.value)} placeholder="New layer, for example Bowings" aria-label="New layer name" />
            <button className="btn" type="submit">
              Add layer
            </button>
          </form>

          <h2 className="drawer-subhead">Share markings</h2>
          <p className="empty">Send your markings to someone with the same PDF, such as a stand partner. Only the layers that are showing are included, with bookmarks, jump links, bars and letters, and cut pages. Theirs arrive as new layers of their own.</p>
          <div className="tool-row">
            <button
              className="btn"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const n = await shareMarkings(score);
                  showToast(`Markings file ready: ${n} ${n === 1 ? 'marking' : 'markings'}.`);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Icon name="download" size={18} />
              Share markings
            </button>
            <button
              className="btn"
              disabled={busy}
              onClick={async () => {
                const [file] = await pickFile('.json,application/json');
                if (!file) return;
                setBusy(true);
                try {
                  const r = await importMarkings(score, file);
                  let text = `Added ${r.markings} ${r.markings === 1 ? 'marking' : 'markings'} on ${r.layers.length === 1 ? 'a new layer' : `${r.layers.length} new layers`}.`;
                  text += r.notes;
                  if (r.otherEdition) text += ' They were made on a different copy of this PDF, so check they line up.';
                  showToast(text);
                } catch (error) {
                  showToast(error instanceof Error ? error.message : 'The markings could not be read.');
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Icon name="upload" size={18} />
              Import markings
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
