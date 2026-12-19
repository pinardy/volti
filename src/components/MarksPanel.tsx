import { useState } from 'react';
import { usePresence } from '../presence';
import { useStore } from '../store';
import { Icon } from './Icon';
import { Contents } from './Panels';
import { RenameForm } from './LibraryPanel';

export function MarksPanel() {
  const open = useStore((s) => s.panel === 'marks');
  const score = useStore((s) => (s.activeId ? s.scores[s.activeId] : null));
  const page = useStore((s) => (s.activeId ? s.positions[s.activeId]?.page : 1)) ?? 1;
  const { setPanel, addBookmark, removeBookmark, renameBookmark, removeLink, goTo, setAnnotating, setTool } = useStore.getState();
  const [title, setTitle] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const { mounted, closing } = usePresence(open && !!score);
  if (!mounted || !score) return null;

  const links = [...score.links].sort((a, b) => a.from.page - b.from.page);

  return (
    <div className={`presence${closing ? ' is-closing' : ''}`}>
      <div className="scrim" onClick={() => setPanel(null)} />
      <aside className="drawer drawer-right" aria-label="Bookmarks and jump links">
        <div className="drawer-head">
          <h2>Bookmarks</h2>
          <button className="icon-btn" aria-label="Close" onClick={() => setPanel(null)}>
            <Icon name="close" />
          </button>
        </div>
        <div className="drawer-body">
          <Contents
            scoreId={score.id}
            onPick={(p) => {
              goTo(p);
              setPanel(null);
            }}
          />
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              addBookmark(title);
              setTitle('');
            }}
          >
            <input value={title} onChange={(e) => setTitle(e.currentTarget.value)} placeholder="Name, for example Trio or Cadenza" aria-label="Bookmark name" />
            <button className="btn btn-primary" type="submit">
              Bookmark page {page}
            </button>
          </form>
          {score.bookmarks.length ? (
            <ul className="rows">
              {score.bookmarks.map((bookmark) => (
                <li key={bookmark.id} className="row">
                  {renaming === bookmark.id ? (
                    <RenameForm
                      value={bookmark.title}
                      label={`New name for ${bookmark.title}`}
                      onSave={(name) => {
                        renameBookmark(bookmark.id, name);
                        setRenaming(null);
                      }}
                      onCancel={() => setRenaming(null)}
                    />
                  ) : (
                    <>
                      <button
                        className="row-main"
                        onClick={() => {
                          goTo(bookmark.page);
                          setPanel(null);
                        }}
                      >
                        <span className="row-title">{bookmark.title}</span>
                        <span className="row-sub">Page {bookmark.page}</span>
                      </button>
                      <button className="icon-btn" aria-label={`Rename bookmark ${bookmark.title}`} onClick={() => setRenaming(bookmark.id)}>
                        <Icon name="rename" size={20} />
                      </button>
                      <button className="icon-btn" aria-label={`Remove bookmark ${bookmark.title}`} onClick={() => removeBookmark(bookmark.id)}>
                        <Icon name="close" size={20} />
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Bookmark the pages you return to, such as the start of each movement.</p>
          )}

          <h2 className="drawer-subhead">Jump links</h2>
          {links.length ? (
            <ul className="rows">
              {links.map((link) => (
                <li key={link.id} className="row">
                  <button
                    className="row-main"
                    onClick={() => {
                      goTo(link.from.page);
                      setPanel(null);
                    }}
                  >
                    <span className="row-title">{link.label || 'Jump'}</span>
                    <span className="row-sub">
                      From page {link.from.page} to page {link.to.page}
                    </span>
                  </button>
                  <button className="icon-btn" aria-label="Remove jump link" onClick={() => removeLink(score.id, link.id)}>
                    <Icon name="close" size={20} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">A jump link is a button on the page that takes you straight to another spot, for repeats, D.S. and codas.</p>
          )}
          <button
            className="btn"
            onClick={() => {
              setAnnotating(true);
              setTool('link');
              setPanel(null);
            }}
          >
            Add a jump link
          </button>
        </div>
      </aside>
    </div>
  );
}
