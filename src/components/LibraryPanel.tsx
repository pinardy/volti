import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { create } from 'zustand';
import { failureText } from '../failure';
import { useBackCloses } from '../back';
import { usePresence } from '../presence';
import { startReorder } from '../reorder';
import { Cover } from './Cover';
import { InstallCard, KeptLine } from './InstallCard';
import { pickPdfs } from '../files';
import { checkKept, useInstallCard } from '../keeping';
import { usePaper } from '../paper';
import { useStore } from '../store';
import type { LibrarySort, LibraryView, Score, Setlist } from '../types';
import type { OpenedBackup, RestoreMode } from '../backup';
import { pickFile } from '../files';
import { readReplacement, type Replacement } from '../replacing';
import { Icon, type IconName } from './Icon';

function megabytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

/** Delete button that asks once more in place, instead of a system dialog. */
export function DeleteButton({ label, onDelete }: { label: string; onDelete(): void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3500);
    return () => clearTimeout(timer);
  }, [armed]);
  return armed ? (
    <button className="btn btn-danger" onClick={onDelete} autoFocus>
      Delete
    </button>
  ) : (
    <button className="icon-btn" aria-label={label} onClick={() => setArmed(true)}>
      <Icon name="trash" size={20} />
    </button>
  );
}

export function RenameForm({ value, label, onSave, onCancel }: { value: string; label: string; onSave(name: string): void; onCancel(): void }) {
  const [name, setName] = useState(value);
  return (
    <form
      className="inline-form row-rename"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(name);
      }}
    >
      <input autoFocus value={name} aria-label={label} onChange={(e) => setName(e.currentTarget.value)} onKeyDown={(e) => e.key === 'Escape' && onCancel()} />
      <button className="btn btn-primary" type="submit">
        Save
      </button>
      <button className="btn" type="button" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}

type Sort = LibrarySort;

const VIEWS: { view: LibraryView; label: string; icon: IconName }[] = [
  { view: 'covers', label: 'Covers', icon: 'grid' },
  { view: 'list', label: 'List', icon: 'contents' },
];

/**
 * The details of a score. With `incoming`, it opened for a file chosen with "Replace the PDF…" in the
 * score's menu: it shows how that goes, asks what there is to ask, and closes when it is over.
 */
function DetailsForm({ score, incoming, onDone }: { score: Score; incoming?: File; onDone(): void }) {
  const updateScore = useStore((s) => s.updateScore);
  const removeScore = useStore((s) => s.removeScore);
  const [name, setName] = useState(score.name);
  const [composer, setComposer] = useState(score.composer ?? '');
  const folders = useStore((s) => s.folders);
  const [tags, setTags] = useState(score.tags ?? []);
  const [newFolder, setNewFolder] = useState('');
  // Folders to offer: every one there is, plus any just typed here.
  const offered = [...new Set([...folders, ...tags])].sort((a, b) => a.localeCompare(b));
  const addNew = () => {
    const name = newFolder.trim();
    if (name && !tags.includes(name)) setTags([...tags, name]);
    setNewFolder('');
  };
  // Another PDF for this score: being read or stored, or waiting for an answer about its number of pages.
  const [replacing, setReplacing] = useState(false);
  const [asking, setAsking] = useState<Replacement | null>(null);
  // On a phone the question would open below the edge of the screen.
  const askingRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    askingRef.current?.scrollIntoView({ block: 'nearest' });
  }, [asking]);
  const replaceWith = async (file: File) => {
    setAsking(null);
    setReplacing(true);
    try {
      const replacement = await readReplacement(score.id, file);
      if (replacement?.question) {
        setAsking(replacement);
        return;
      }
      await replacement?.run();
    } finally {
      setReplacing(false);
    }
    if (incoming) onDone();
  };
  const replace = async () => {
    const [file] = await pickFile('application/pdf,.pdf');
    if (file) await replaceWith(file);
  };
  const answer = async (replacement: Replacement) => {
    setAsking(null);
    setReplacing(true);
    try {
      await replacement.run();
    } finally {
      setReplacing(false);
    }
    if (incoming) onDone();
  };
  // Once for the file this opened with, also where effects run twice.
  const taken = useRef<File | null>(null);
  useEffect(() => {
    if (!incoming || taken.current === incoming) return;
    taken.current = incoming;
    void replaceWith(incoming);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);
  return (
    <form
      className="details-form"
      onSubmit={(e) => {
        e.preventDefault();
        updateScore(score.id, {
          name,
          composer,
          tags: newFolder.trim() ? [...tags, newFolder] : tags,
        });
        onDone();
      }}
    >
      <label>
        Title
        {/* Not while a file is taking the score's place: on a tablet the keyboard would come up over it. */}
        <input autoFocus={!incoming} value={name} onChange={(e) => setName(e.currentTarget.value)} />
      </label>
      <label>
        Composer
        <input value={composer} onChange={(e) => setComposer(e.currentTarget.value)} placeholder="For example Elgar" />
      </label>
      <div className="details-folders" role="group" aria-label="Folders">
        <span>Folders</span>
        <div className="chips">
          {offered.map((f) => (
            <button
              key={f}
              type="button"
              className={`chip${tags.includes(f) ? ' is-on' : ''}`}
              aria-pressed={tags.includes(f)}
              onClick={() => setTags(tags.includes(f) ? tags.filter((t) => t !== f) : [...tags, f])}
            >
              {f}
            </button>
          ))}
          <input
            className="chip-input"
            value={newFolder}
            onChange={(e) => setNewFolder(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || !newFolder.trim()) return;
              e.preventDefault();
              addNew();
            }}
            onBlur={addNew}
            placeholder="New folder"
            aria-label="Add to a new folder"
          />
        </div>
      </div>
      <p className="details-info">
        {score.pageCount} {score.pageCount === 1 ? 'page' : 'pages'}, {megabytes(score.bytes)}
      </p>
      <div className="details-replace">
        <button className="btn" type="button" disabled={replacing} onClick={() => void replace()}>
          {replacing ? 'Replacing…' : 'Replace the PDF…'}
        </button>
        <p className="details-info">For a corrected part or a cleaner copy. Your markings stay.</p>
      </div>
      {asking && (
        <div className="notice replace-choice" role="alertdialog" aria-label="Replace the PDF" ref={askingRef}>
          <p>{asking.question}</p>
          <button className="btn btn-primary" type="button" autoFocus onClick={() => void answer(asking)}>
            Replace
          </button>
          <button className="btn" type="button" onClick={() => (incoming ? onDone() : setAsking(null))}>
            Cancel
          </button>
        </div>
      )}
      <div className="tool-row">
        <button className="btn btn-primary" type="submit">
          Save
        </button>
        <button className="btn" type="button" onClick={onDone}>
          Cancel
        </button>
        <button
          className="icon-btn delete-slot"
          type="button"
          aria-label={`Delete ${score.name}`}
          data-tip="Delete"
          onClick={() => {
            onDone();
            void removeScore(score.id);
          }}
        >
          <Icon name="trash" size={20} />
        </button>
      </div>
    </form>
  );
}

const DAY = 24 * 60 * 60 * 1000;

/** How many scores are in no backup yet, and whether it is time to say so. */
function useBackupState() {
  const scores = useStore((s) => s.scores);
  const lastBackupAt = useStore((s) => s.lastBackupAt);
  const snoozedUntil = useStore((s) => s.backupSnoozedUntil);
  const all = Object.values(scores);
  const fresh = all.filter((s) => s.addedAt > (lastBackupAt ?? 0));
  const oldest = Math.min(...fresh.map((s) => s.addedAt));
  // Speak up after five new scores, or when even one has gone a month without a backup.
  const due = fresh.length >= 5 || (fresh.length > 0 && Date.now() - oldest > 30 * DAY);
  return {
    total: all.length,
    bytes: all.reduce((n, s) => n + s.bytes, 0),
    fresh: fresh.length,
    lastBackupAt,
    due,
    nudge: due && Date.now() > snoozedUntil,
  };
}

function ago(time: number) {
  const days = Math.floor((Date.now() - time) / DAY);
  if (days < 1) return 'today';
  if (days < 2) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}

const pagesOf = (score: Score) => `${score.pageCount} ${score.pageCount === 1 ? 'page' : 'pages'}`;

/** The menu of a score: which score, the three dots it opened from, and where on the screen it goes. */
interface ScoreMenuAt {
  score: Score;
  button: HTMLButtonElement;
  byKeyboard: boolean;
  style: CSSProperties;
}

const MENU_WIDTH = 264;
/** Room the menu needs under the three dots. With less, it opens above them. */
const MENU_HEIGHT = 190;

/** What the three dots of a score lead to: its details, another PDF in its place, and deleting it. */
function ScoreMenu({ at, closing, onClose, onEdit, onReplace, onDelete }: { at: ScoreMenuAt; closing: boolean; onClose(): void; onEdit(): void; onReplace(): void; onDelete(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  // Opened with a key, the menu takes the focus, so the arrow keys work in it straight away.
  useEffect(() => {
    if (at.byKeyboard) ref.current?.querySelector<HTMLElement>('.menu-item')?.focus();
  }, [at]);
  // Up and down move through the menu instead of turning the page behind the library.
  const keys = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('.menu-item')];
    const from = items.indexOf(e.target as HTMLElement);
    const to = { ArrowDown: from + 1, ArrowUp: from < 0 ? items.length - 1 : from - 1, Home: 0, End: items.length - 1 }[e.key];
    if (to === undefined) return;
    items[(to + items.length) % items.length]?.focus();
    e.preventDefault();
    e.stopPropagation();
  };
  const name = at.score.name;
  return (
    <>
      {!closing && <div className="scrim scrim-clear" onClick={onClose} />}
      <div className={`menu score-menu${closing ? ' is-closing' : ''}`} role="menu" aria-label={`More for ${name}`} style={at.style} ref={ref} onKeyDown={keys}>
        <button className="menu-item" role="menuitem" onClick={onEdit}>
          <span className="menu-icon">
            <Icon name="rename" size={20} />
          </span>
          <span className="menu-text">
            Edit details
            <small>Title, composer and folders</small>
          </span>
        </button>
        <button className="menu-item" role="menuitem" onClick={onReplace}>
          <span className="menu-icon">
            <Icon name="upload" size={20} />
          </span>
          <span className="menu-text">
            Replace the PDF…
            <small>Your markings stay</small>
          </span>
        </button>
        <button className="menu-item is-danger" role="menuitem" onClick={onDelete}>
          <span className="menu-icon">
            <Icon name="trash" size={20} />
          </span>
          <span className="menu-text">Delete</span>
        </button>
      </div>
    </>
  );
}

/**
 * Some scores, each opening its score, with a menu behind its three dots and its details form in place when
 * editing. They show as covers in a grid, or as a list: the grid cuts a long name after three lines, the
 * list shows every name in full.
 */
function ScoreList({ list }: { list: Score[] }) {
  const tabs = useStore((s) => s.tabs);
  // Anything but a list is covers, whatever an older or a newer version stored.
  const asList = useStore((s) => s.settings.libraryView) === 'list';
  const { openScore, removeScore } = useStore.getState();
  // The score whose details are open, and the file that is to take its place when they opened for that.
  const [editing, setEditing] = useState<{ id: string; incoming?: File } | null>(null);
  const [menu, setMenu] = useState<ScoreMenuAt | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const presence = usePresence(menuOpen, 140);

  const openMenu = (score: Score, e: ReactMouseEvent<HTMLButtonElement>) => {
    const dots = e.currentTarget.getBoundingClientRect();
    const width = Math.min(MENU_WIDTH, innerWidth - 16);
    // Its right edge under the dots, or its left edge where that would run off the screen.
    const toLeft = dots.right - width >= 8;
    const left = toLeft ? dots.right - width : Math.min(dots.left, innerWidth - width - 8);
    const below = innerHeight - dots.bottom >= MENU_HEIGHT;
    setMenu({
      score,
      button: e.currentTarget,
      // A click made with a key has no pointer behind it.
      byKeyboard: e.detail === 0,
      style: {
        left,
        width,
        ...(below ? { top: dots.bottom + 2 } : { bottom: innerHeight - dots.top + 2 }),
        transformOrigin: `${below ? 'top' : 'bottom'} ${toLeft ? 'right' : 'left'}`,
      },
    });
    setMenuOpen(true);
  };
  const closeMenu = () => setMenuOpen(false);
  useBackCloses(menuOpen, closeMenu);
  // Escape closes the menu before it closes the library, and the focus goes back to the three dots.
  useEffect(() => {
    if (!menuOpen || !menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      menu.button.focus();
      setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [menuOpen, menu]);

  const replace = (score: Score) => {
    closeMenu();
    // The file is asked for at once, while the tap still counts as one. The details open only if one is chosen.
    void pickFile('application/pdf,.pdf').then(([file]) => file && setEditing({ id: score.id, incoming: file }));
  };

  const item = (score: Score) => {
    const isOpen = tabs.includes(score.id);
    const open = `Open ${score.name}${isOpen ? ', already open' : ''}`;
    const showing = menuOpen && menu?.score.id === score.id;
    const details = (
      <button className={`icon-btn score-more${showing ? ' is-open' : ''}`} aria-label={`More for ${score.name}`} aria-haspopup="menu" aria-expanded={showing} onClick={(e) => openMenu(score, e)}>
        <Icon name="more" size={20} />
      </button>
    );
    if (editing?.id === score.id) {
      return (
        <li key={score.id} className={asList ? 'row is-editing' : 'cover-card is-editing'}>
          <DetailsForm score={score} incoming={editing.incoming} onDone={() => setEditing(null)} />
        </li>
      );
    }
    if (asList) {
      return (
        <li key={score.id} className="row">
          <button className="row-main score-pick" onClick={() => openScore(score.id)} aria-label={open}>
            <Cover score={score} />
            <span className="row-text">
              <span className="row-title">{score.name}</span>
              <span className="row-sub">
                {score.composer ? `${score.composer}, ${pagesOf(score)}` : pagesOf(score)}
                {isOpen && <span className="cover-badge">Open</span>}
              </span>
            </span>
          </button>
          {details}
        </li>
      );
    }
    return (
      <li key={score.id} className="cover-card">
        <button className="cover-main" onClick={() => openScore(score.id)} aria-label={open}>
          <Cover score={score} />
          {isOpen && <span className="cover-badge">Open</span>}
        </button>
        {/* A name cut after three lines shows in full when a finger is held on it, or a mouse rests on it. */}
        <span className="cover-title" data-tip={score.name}>
          {score.name}
        </span>
        <span className="cover-sub">{score.composer || pagesOf(score)}</span>
        {details}
      </li>
    );
  };

  return (
    <>
      <ul className={asList ? 'rows score-rows' : 'covers'}>{list.map(item)}</ul>
      {presence.mounted && menu && (
        <ScoreMenu
          at={menu}
          closing={presence.closing}
          onClose={closeMenu}
          onEdit={() => {
            closeMenu();
            setEditing({ id: menu.score.id });
          }}
          onReplace={() => replace(menu.score)}
          onDelete={() => {
            closeMenu();
            void removeScore(menu.score.id);
          }}
        />
      )}
    </>
  );
}

const countOf = (n: number) => `${n} ${n === 1 ? 'score' : 'scores'}`;

/**
 * One folder, opened: its scores, and the ways to fill, rename or delete it.
 * A folder is a name shared by the scores in it (stored as the score's tags),
 * so a score can be in more than one, and deleting a folder keeps its scores.
 */
function FolderView({
  name,
  query,
  sort,
  search,
  startChoosing,
  onRename,
  onClose,
}: {
  name: string;
  query: string;
  sort: Sort;
  search: React.ReactNode;
  startChoosing: boolean;
  onRename(name: string): void;
  onClose(): void;
}) {
  const scores = useStore((s) => s.scores);
  const { updateScore, showToast, renameFolder, deleteFolder } = useStore.getState();
  const [choosing, setChoosing] = useState(startChoosing);
  const [renaming, setRenaming] = useState(false);
  const all = Object.values(scores);
  const inside = all.filter((s) => s.tags?.includes(name));

  const put = (score: Score, on: boolean) =>
    updateScore(score.id, {
      tags: on ? [...(score.tags ?? []), name] : (score.tags ?? []).filter((t) => t !== name),
    });

  const rename = (to: string) => {
    const next = to.trim();
    setRenaming(false);
    if (!next || next === name) return;
    renameFolder(name, next);
    onRename(next);
  };

  const remove = () => {
    deleteFolder(name);
    showToast(inside.length ? `Folder “${name}” deleted. Its scores are still in the library.` : `Folder “${name}” deleted.`);
    onClose();
  };

  return (
    <>
      {renaming ? (
        <RenameForm value={name} label={`New name for the folder ${name}`} onSave={rename} onCancel={() => setRenaming(false)} />
      ) : (
        <div className="folder-head">
          <button className="icon-btn" aria-label="Back to all scores" data-tip="All scores" onClick={onClose}>
            <Icon name="left" />
          </button>
          <div className="folder-head-text">
            <h3>{name}</h3>
            <span>{countOf(inside.length)}</span>
          </div>
          <button className="icon-btn" aria-label={`Rename the folder ${name}`} data-tip="Rename" onClick={() => setRenaming(true)}>
            <Icon name="rename" size={20} />
          </button>
          <DeleteButton label={`Delete the folder ${name}. Its scores stay in the library.`} onDelete={remove} />
        </div>
      )}
      {search}
      <button className={`btn folder-choose${choosing ? ' btn-primary' : ''}`} aria-pressed={choosing} onClick={() => setChoosing(!choosing)}>
        <Icon name={choosing ? 'check' : 'plus'} size={18} />
        {choosing ? 'Done' : 'Add or remove scores'}
      </button>
      {choosing && <p className="folder-hint">Tap scores to put them in this folder or take them out.</p>}
      {choosing ? (
        <ul className="rows folder-picks">
          {filterScores(all, query, 'name').map((score) => {
            const on = !!score.tags?.includes(name);
            return (
              <li key={score.id} className="row">
                <button className="row-main folder-pick" role="checkbox" aria-checked={on} onClick={() => put(score, !on)}>
                  <span className={`folder-check${on ? ' is-on' : ''}`}>{on && <Icon name="check" size={16} />}</span>
                  <span className="row-text">
                    <span className="row-title">{score.name}</span>
                    {score.composer && <span className="row-sub">{score.composer}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : inside.length ? (
        <ScoreList list={filterScores(inside, query, sort)} />
      ) : (
        <p className="empty">This folder is empty. Choose Add or remove scores to put some in it. A score can be in more than one folder.</p>
      )}
    </>
  );
}

function filterScores(list: Score[], query: string, sort: Sort) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return list
    .filter((s) => {
      const hay = [s.name, s.composer ?? '', ...(s.tags ?? [])].join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => {
      if (sort === 'composer') return (a.composer || '\uffff').localeCompare(b.composer || '\uffff') || a.name.localeCompare(b.name);
      if (sort === 'opened') return (b.openedAt ?? 0) - (a.openedAt ?? 0);
      if (sort === 'added') return b.addedAt - a.addedAt;
      return a.name.localeCompare(b.name);
    });
}

function Scores({ onBackUp }: { onBackUp(): void }) {
  const backup = useBackupState();
  const card = useInstallCard();
  const scores = useStore((s) => s.scores);
  const [query, setQuery] = useState('');
  // Kept with the settings, so the library opens in the order it was left in.
  const sort = useStore((s) => s.settings.librarySort);
  // So is the choice between covers and a list.
  const view: LibraryView = useStore((s) => s.settings.libraryView) === 'list' ? 'list' : 'covers';
  const { updateSettings } = useStore.getState();
  // The open folder, and whether it was just made (so it opens ready to fill).
  const [folder, setFolder] = useState<{ name: string; fresh: boolean } | null>(null);
  const [naming, setNaming] = useState(false);
  const [newName, setNewName] = useState('');
  const allFolders = useStore((s) => s.folders);

  const all = Object.values(scores);
  if (!all.length) {
    return <p className="empty">No scores yet. Add PDF files or scan paper music, and they are kept on this device so they open without a connection.</p>;
  }
  const counts = new Map<string, number>(allFolders.map((f) => [f, 0]));
  for (const s of all) for (const t of s.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const folders = [...counts.keys()].filter((f) => words.every((w) => f.toLowerCase().includes(w))).sort((a, b) => a.localeCompare(b));
  const list = filterScores(all, query, sort);

  const create = () => {
    const name = newName.trim();
    if (!name) return;
    setNaming(false);
    setNewName('');
    setQuery('');
    setFolder({ name, fresh: !counts.has(name) });
    useStore.getState().createFolder(name);
  };

  const search = (
    <div className="search-row">
      <label className="search">
        <Icon name="search" size={18} />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          placeholder={folder ? `Search ${folder.name}` : 'Search titles, composers, folders'}
          aria-label="Search scores"
        />
      </label>
      {/* Together, so that where the row is too narrow for all three they go below the search box as one. */}
      <div className="search-tools">
        <select value={sort} onChange={(e) => updateSettings({ librarySort: e.currentTarget.value as Sort })} aria-label="Sort scores">
          <option value="name">Title</option>
          <option value="composer">Composer</option>
          <option value="opened">Recently opened</option>
          <option value="added">Recently added</option>
        </select>
        <div className="segments segments-inline view-toggle" role="radiogroup" aria-label="Show scores as">
          {VIEWS.map(({ view: v, label, icon }) => (
            <button key={v} role="radio" aria-checked={view === v} aria-label={label} data-tip={label} className={view === v ? 'is-on' : ''} onClick={() => updateSettings({ libraryView: v })}>
              <Icon name={icon} size={20} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {!folder && search}
      <InstallCard onBackUp={onBackUp} />
      {/* The card for iPad and iPhone asks for a backup as well: one of them is enough. */}
      {backup.nudge && card !== 'home-screen' && (
        <div className="notice" role="status">
          <p>
            {backup.fresh} {backup.fresh === 1 ? 'score is' : 'scores are'} not in a backup yet. They live only on this device.
          </p>
          <button className="btn btn-primary" onClick={onBackUp}>
            Back up
          </button>
          <button className="btn" onClick={() => useStore.getState().snoozeBackup()}>
            Later
          </button>
        </div>
      )}
      {folder ? (
        <FolderView
          key={folder.name}
          name={folder.name}
          query={query}
          sort={sort}
          search={search}
          startChoosing={folder.fresh}
          onRename={(name) => setFolder({ name, fresh: false })}
          onClose={() => {
            setFolder(null);
            setQuery('');
          }}
        />
      ) : (
        <>
          {(folders.length > 0 || !words.length) && (
            <section aria-label="Folders">
              <h3 className="library-heading">Folders</h3>
              <ul className="folders">
                {folders.map((f) => (
                  <li key={f}>
                    <button className="folder-tile" onClick={() => setFolder({ name: f, fresh: false })} aria-label={`${f}, ${countOf(counts.get(f)!)}`}>
                      <Icon name="folder" />
                      <span className="folder-text">
                        <span className="folder-name">{f}</span>
                        <span className="folder-count">{countOf(counts.get(f)!)}</span>
                      </span>
                    </button>
                  </li>
                ))}
                {!words.length && (
                  <li className={naming ? 'folders-wide' : undefined}>
                    {naming ? (
                      <form
                        className="inline-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          create();
                        }}
                      >
                        <input
                          autoFocus
                          value={newName}
                          onChange={(e) => setNewName(e.currentTarget.value)}
                          onKeyDown={(e) => e.key === 'Escape' && setNaming(false)}
                          placeholder="Name, for example Grade 6"
                          aria-label="New folder name"
                        />
                        <button className="btn btn-primary" type="submit" disabled={!newName.trim()}>
                          Create
                        </button>
                        <button className="btn" type="button" onClick={() => setNaming(false)}>
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <button className="folder-tile folder-new" onClick={() => setNaming(true)}>
                        <Icon name="plus" />
                        <span className="folder-name">New folder</span>
                      </button>
                    )}
                  </li>
                )}
              </ul>
            </section>
          )}
          <h3 className="library-heading">All scores</h3>
          {list.length ? <ScoreList list={list} /> : <p className="empty">No scores match. Try fewer words.</p>}
        </>
      )}
    </>
  );
}

function SetlistCard({ setlist }: { setlist: Setlist }) {
  const scores = useStore((s) => s.scores);
  const { openSetlist, renameSetlist, removeSetlist, addToSetlist, removeFromSetlist, moveInSetlist } = useStore.getState();
  const last = setlist.scoreIds.length - 1;
  const [open, setOpen] = useState(setlist.scoreIds.length === 0);
  const [renaming, setRenaming] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const available = Object.values(scores).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <li className="setlist">
      {renaming ? (
        <div className="row">
          <RenameForm
            value={setlist.name}
            label={`New name for ${setlist.name}`}
            onCancel={() => setRenaming(false)}
            onSave={(name) => {
              renameSetlist(setlist.id, name);
              setRenaming(false);
            }}
          />
        </div>
      ) : (
        <div className="row">
          <button className="row-main" aria-expanded={open} onClick={() => setOpen(!open)}>
            <span className="row-title">{setlist.name}</span>
            <span className="row-sub">
              {setlist.scoreIds.length} {setlist.scoreIds.length === 1 ? 'score' : 'scores'}
            </span>
          </button>
          <button className="btn btn-primary" disabled={!setlist.scoreIds.length} onClick={() => openSetlist(setlist.id)}>
            Open as tabs
          </button>
        </div>
      )}
      {open && (
        <div className="setlist-body">
          <ol className="rows">
            {setlist.scoreIds.map((scoreId, index) => (
              <li key={`${scoreId}-${index}`} className="row row-compact">
                <button
                  className="icon-btn drag-handle"
                  aria-label={`Move ${scores[scoreId]?.name ?? 'score'}. Drag, or use the up and down arrow keys.`}
                  data-tip="Drag to reorder"
                  disabled={last < 1}
                  onPointerDown={(e) => {
                    const row = e.currentTarget.closest<HTMLElement>('.row')!;
                    startReorder(e, {
                      item: row,
                      container: row.parentElement!,
                      selector: ':scope > .row',
                      axis: 'y',
                      onDrop: (from, to) => moveInSetlist(setlist.id, from, to),
                    });
                  }}
                  onKeyDown={(e) => {
                    const to = e.key === 'ArrowUp' ? index - 1 : e.key === 'ArrowDown' ? index + 1 : -1;
                    if (to < 0 || to > last) return;
                    e.preventDefault();
                    e.stopPropagation();
                    moveInSetlist(setlist.id, index, to);
                    // Keep hold of the same score, which now sits in another row.
                    const list = e.currentTarget.closest('ol')!;
                    requestAnimationFrame(() => list.querySelectorAll<HTMLElement>('.drag-handle')[to]?.focus());
                  }}
                >
                  <Icon name="grip" size={20} />
                </button>
                <span className="row-index">{index + 1}</span>
                <span className="row-title">
                  {scores[scoreId]?.name ?? 'Deleted score'}
                  {setlist.scoreIds.indexOf(scoreId) < index && <span className="row-note"> (again)</span>}
                </span>
                {scores[scoreId] && (
                  <button className="icon-btn" aria-label={`Play ${scores[scoreId].name} again at the end`} data-tip="Play again later" onClick={() => addToSetlist(setlist.id, scoreId)}>
                    <Icon name="copy" size={18} />
                  </button>
                )}
                <button className="icon-btn" aria-label="Remove from setlist" onClick={() => removeFromSetlist(setlist.id, index)}>
                  <Icon name="close" size={20} />
                </button>
              </li>
            ))}
          </ol>
          <div className="setlist-tools">
            <button className={`btn${choosing ? ' btn-primary' : ''}`} aria-pressed={choosing} disabled={!available.length} onClick={() => setChoosing(!choosing)}>
              <Icon name={choosing ? 'check' : 'plus'} size={18} />
              {choosing ? 'Done' : available.length ? 'Add or remove scores' : 'Add PDFs to the library first'}
            </button>
            <button className="icon-btn" aria-label={`Rename ${setlist.name}`} onClick={() => setRenaming(true)}>
              <Icon name="rename" size={20} />
            </button>
            <DeleteButton label={`Delete ${setlist.name}`} onDelete={() => removeSetlist(setlist.id)} />
          </div>
          {choosing && (
            <>
              <p className="folder-hint">Tap scores to add them to the end of this setlist or take them out.</p>
              <ul className="rows folder-picks">
                {available.map((score) => {
                  const at = setlist.scoreIds.indexOf(score.id);
                  return (
                    <li key={score.id} className="row">
                      <button
                        className="row-main folder-pick"
                        role="checkbox"
                        aria-checked={at >= 0}
                        onClick={() => (at >= 0 ? removeFromSetlist(setlist.id, at) : addToSetlist(setlist.id, score.id))}
                      >
                        <span className={`folder-check${at >= 0 ? ' is-on' : ''}`}>{at >= 0 && <Icon name="check" size={16} />}</span>
                        <span className="row-text">
                          <span className="row-title">{score.name}</span>
                          {score.composer && <span className="row-sub">{score.composer}</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}
    </li>
  );
}

function Setlists() {
  const setlists = useStore((s) => s.setlists);
  const createSetlist = useStore((s) => s.createSetlist);
  const [name, setName] = useState('');

  return (
    <>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          createSetlist(name);
          setName('');
        }}
      >
        <input value={name} onChange={(e) => setName(e.currentTarget.value)} placeholder="Name, for example Sunday rehearsal" aria-label="New setlist name" />
        <button className="btn" type="submit">
          Create setlist
        </button>
      </form>
      {setlists.length ? (
        <ul className="rows">
          {setlists.map((setlist) => (
            <SetlistCard key={setlist.id} setlist={setlist} />
          ))}
        </ul>
      ) : (
        <p className="empty">A setlist is an ordered group of scores. Opening one puts each score in its own tab, in playing order.</p>
      )}
    </>
  );
}

function BackupRow() {
  const { reloadLibrary, showToast, markBackedUp, applyPen } = useStore.getState();
  const state = useBackupState();
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null);
  // A backup that holds scores already here waits for you to say which copy to keep.
  const [asking, setAsking] = useState<OpenedBackup | null>(null);

  const restore = async (backup: OpenedBackup, mode: RestoreMode) => {
    setAsking(null);
    setBusy('restore');
    try {
      const r = await backup.restore(mode);
      await reloadLibrary();
      if (r.replaced.length) {
        // Undo steps for the old markings no longer fit the restored ones.
        useStore.setState((s) => ({
          history: Object.fromEntries(Object.entries(s.history).filter(([id]) => !r.replaced.includes(id))),
        }));
      }
      if (r.pen) applyPen(r.pen);
      const parts: string[] = [];
      if (r.added) parts.push(`added ${r.added} ${r.added === 1 ? 'score' : 'scores'}`);
      if (r.replaced.length) parts.push(`replaced ${r.replaced.length} with the backup's ${r.replaced.length === 1 ? 'copy' : 'copies'}`);
      if (r.setlists) parts.push(`${r.setlists} ${r.setlists === 1 ? 'setlist' : 'setlists'}`);
      let text = parts.length ? `Restored: ${parts.join(', ')}.` : 'Nothing new in this backup.';
      if (r.skipped) text += ` ${r.skipped} already here ${r.skipped === 1 ? 'was' : 'were'} kept as ${r.skipped === 1 ? 'it was' : 'they were'}.`;
      showToast(text + r.notes);
    } catch (error) {
      showToast(failureText(error, error instanceof Error ? error.message : 'The backup could not be read.'));
    } finally {
      setBusy(null);
    }
  };
  const [quota, setQuota] = useState<number | null>(null);
  useEffect(() => {
    void navigator.storage
      ?.estimate?.()
      .then((e) => setQuota(e.quota && e.usage !== undefined ? e.quota - e.usage : null))
      .catch(() => {});
    void checkKept();
  }, [state.bytes]);

  let status = 'Nothing to back up yet.';
  if (state.total) {
    if (!state.lastBackupAt) status = 'Never backed up from this device.';
    else {
      status = `Last backup: ${ago(state.lastBackupAt)}.`;
      status += state.fresh ? ` ${state.fresh} ${state.fresh === 1 ? 'score' : 'scores'} added since.` : ' Every score is in it.';
    }
  }

  return (
    <div className="backup-row">
      <p className={`backup-status${state.due ? ' is-due' : ''}`}>{status}</p>
      <p>Scores live only on this device. Keep a backup file somewhere safe, and use it to move to a new tablet. Markings added since the last backup are only saved by making a new one.</p>
      <div className="tool-row">
        <button
          className={`btn${state.due ? ' btn-primary' : ''}`}
          disabled={!!busy || !state.total}
          onClick={async () => {
            setBusy('backup');
            try {
              const { backUpLibrary } = await import('../backup');
              const { count, saved } = await backUpLibrary();
              if (saved) {
                markBackedUp();
                showToast(`Backup ready: ${count} ${count === 1 ? 'score' : 'scores'}.`);
              }
            } catch (error) {
              showToast(failureText(error, 'The backup could not be made. Check that the device has free space.'));
            } finally {
              setBusy(null);
            }
          }}
        >
          <Icon name="download" size={18} />
          {busy === 'backup' ? 'Backing up…' : 'Back up library'}
        </button>
        <button
          className="btn"
          disabled={!!busy}
          onClick={async () => {
            const [file] = await pickFile('.zip,application/zip');
            if (!file) return;
            setBusy('restore');
            try {
              const { openBackup } = await import('../backup');
              const backup = await openBackup(file);
              setBusy(null);
              if (backup.overlap) setAsking(backup);
              else await restore(backup, 'keep');
            } catch (error) {
              setBusy(null);
              showToast(failureText(error, error instanceof Error ? error.message : 'The backup could not be read.'));
            }
          }}
        >
          <Icon name="upload" size={18} />
          {busy === 'restore' ? 'Restoring…' : 'Restore from backup'}
        </button>
      </div>
      {asking && (
        <div className="notice restore-choice" role="alertdialog" aria-label="Scores already here">
          <p>
            {asking.overlap === asking.total
              ? asking.total === 1
                ? 'The score in this backup is'
                : `All ${asking.total} scores in this backup are`
              : `${asking.overlap} of the ${asking.total} scores in this backup ${asking.overlap === 1 ? 'is' : 'are'}`}{' '}
            already here. Keep the copies on this device, or replace them with the backup's, with its markings, bookmarks and folders? Scores that are not here yet are added either way.
          </p>
          <button className="btn" onClick={() => void restore(asking, 'keep')}>
            Keep mine
          </button>
          <button className="btn btn-primary" onClick={() => void restore(asking, 'replace')}>
            Use the backup's
          </button>
          <button className="btn" onClick={() => setAsking(null)}>
            Cancel
          </button>
        </div>
      )}
      {state.total > 0 && (
        <p className="details-info">
          {state.total} {state.total === 1 ? 'score' : 'scores'} using {megabytes(state.bytes)}
          {quota !== null && `, with room for about ${megabytes(quota)} more`}.
        </p>
      )}
      <KeptLine />
    </div>
  );
}

type View = 'scores' | 'setlists' | 'backup';
/** Which part of the library is showing. Outside the panel, so that Backup can be opened from elsewhere. */
const useView = create<{ view: View }>(() => ({ view: 'scores' }));
const setView = (view: View) => useView.setState({ view });

export function showBackup() {
  setView('backup');
  useStore.getState().setPanel('library');
}

export function LibraryPanel() {
  const open = useStore((s) => s.panel === 'library');
  const setPanel = useStore((s) => s.setPanel);
  const view = useView((s) => s.view);
  const backupDue = useBackupState().due;
  const paper = usePaper();
  const { mounted, closing } = usePresence(open);
  if (!mounted) return null;

  return (
    <div className={`presence${closing ? ' is-closing' : ''}`}>
      <div className="scrim" onClick={() => setPanel(null)} />
      <aside className={`drawer drawer-left drawer-library paper-${paper}`} aria-label="Library">
        <div className="drawer-head">
          <h2>Library</h2>
          <button className="icon-btn" aria-label="Scan paper music" data-tip="Scan paper music" onClick={() => setPanel('scan')}>
            <Icon name="camera" />
          </button>
          <button className="btn btn-primary" onClick={pickPdfs}>
            Add PDFs
          </button>
          <button className="icon-btn" aria-label="Close library" onClick={() => setPanel(null)}>
            <Icon name="close" />
          </button>
        </div>
        <div className="segments" role="tablist">
          <button role="tab" aria-selected={view === 'scores'} className={view === 'scores' ? 'is-on' : ''} onClick={() => setView('scores')}>
            Scores
          </button>
          <button role="tab" aria-selected={view === 'setlists'} className={view === 'setlists' ? 'is-on' : ''} onClick={() => setView('setlists')}>
            Setlists
          </button>
          <button role="tab" aria-selected={view === 'backup'} className={view === 'backup' ? 'is-on' : ''} onClick={() => setView('backup')}>
            Backup
            {backupDue && <span className="dot" aria-label="Backup is due" />}
          </button>
        </div>
        <div className="drawer-body">{view === 'scores' ? <Scores onBackUp={() => setView('backup')} /> : view === 'setlists' ? <Setlists /> : <BackupRow />}</div>
      </aside>
    </div>
  );
}
