import { useBackCloses } from '../back';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NOTE_SIZE, pageKey, useStore } from '../store';
import { DEFAULT_LAYER, layersOf, uid } from '../types';

/** The note that is open, unfolded beside its icon. What is typed is kept when the card closes, however it closes. */
export function NoteCard() {
  const note = useStore((s) => s.openNote);
  if (!note) return null;
  return <Card key={note.id ?? `${note.page}:${note.x}:${note.y}`} note={note} />;
}

type OpenNote = NonNullable<ReturnType<typeof useStore.getState>['openNote']>;

/** Write the text to the page: a new note, a changed one, or none when nothing is left of it. */
function saveNote(note: OpenNote, typed: string) {
  const s = useStore.getState();
  if (note.kind === 'flag') {
    if (note.id) s.updateFlag(note.scoreId, note.id, { text: typed.trim() || undefined });
    return;
  }
  const items = s.items[pageKey(note.scoreId, note.page)];
  const score = s.scores[note.scoreId];
  if (!items || !score) return;
  const text = typed.trim();
  if (note.id) {
    const now = items.find((i) => i.id === note.id);
    if (now?.type !== 'note' || now.text === text) return;
    s.commitItems(note.scoreId, note.page, text ? items.map((i) => (i === now ? { ...now, text } : i)) : items.filter((i) => i !== now));
  } else if (text) {
    // On the active layer, which is shown if it was hidden, like any other marking.
    const layer = score.activeLayer ?? DEFAULT_LAYER;
    if (layersOf(score).find((l) => l.id === layer)?.visible === false) s.setLayerVisible(note.scoreId, layer, true);
    s.commitItems(note.scoreId, note.page, [...items, { id: uid(), type: 'note', x: note.x, y: note.y, size: NOTE_SIZE, text, layer }]);
  }
}

function Card({ note }: { note: OpenNote }) {
  const ref = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const isFlag = note.kind === 'flag';
  const [initial] = useState(() => {
    if (isFlag) return useStore.getState().scores[note.scoreId]?.flags?.find((f) => f.id === note.id)?.text ?? '';
    const item = useStore.getState().items[pageKey(note.scoreId, note.page)]?.find((i) => i.id === note.id);
    return item?.type === 'note' ? item.text : '';
  });
  const page = useStore((s) => s.positions[note.scoreId]?.page);
  const activeId = useStore((s) => s.activeId);
  const { setOpenNote } = useStore.getState();
  const done = useRef(false);

  const close = () => {
    if (done.current) return;
    done.current = true;
    saveNote(note, text.current?.value ?? initial);
    setOpenNote(null);
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  // Back keeps the words, as a tap outside does.
  useBackCloses(true, close);

  // Below the icon, or above it when there is no room; and clear of the on-screen keyboard.
  useLayoutEffect(() => {
    const el = ref.current!;
    const view = window.visualViewport;
    const place = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const height = view?.height ?? window.innerHeight;
      const { anchor } = note;
      const below = anchor.bottom + 8;
      const top = below + h + 8 <= height ? below : anchor.top - h - 8 >= 8 ? anchor.top - h - 8 : height - h - 8;
      setAt({ left: Math.max(8, Math.min(window.innerWidth - w - 8, (anchor.left + anchor.right) / 2 - w / 2)), top: Math.max(8, top) });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    view?.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      view?.removeEventListener('resize', place);
    };
  }, [note]);

  useEffect(() => {
    // A new note is there to be written; one that is being read does not bring up the keyboard.
    if (!note.id) text.current?.focus();
    const away = (e: PointerEvent) => {
      const target = e.target as Element;
      if (ref.current?.contains(target)) return;
      closeRef.current();
      // On the page that tap only closes the card: it must not also draw, turn the page or start another note.
      if (target.closest?.('.stage') && !target.closest('.palette-wrap')) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && !(e.key === 'Enter' && (e.ctrlKey || e.metaKey))) return;
      e.stopImmediatePropagation();
      closeRef.current();
    };
    // After a finger tap the browser sends mouse events for it to the page, which would take the keyboard away again.
    const opened = performance.now();
    const echo = (e: MouseEvent) => {
      if (performance.now() - opened < 600 && !ref.current?.contains(e.target as Node)) e.preventDefault();
    };
    document.addEventListener('mousedown', echo, true);
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('mousedown', echo, true);
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [note.id]);

  // A pedal or another tab moves the page away from under it.
  const opened = useRef({ page, activeId });
  useEffect(() => {
    if (opened.current.page !== page || opened.current.activeId !== activeId) closeRef.current();
  }, [page, activeId]);

  return (
    <div ref={ref} className={`note-card${isFlag ? ' is-flag' : ''}`} role="dialog" aria-label={isFlag ? 'Flag' : 'Note'} style={at ?? { opacity: 0 }}>
      <textarea ref={text} defaultValue={initial} rows={Math.max(4, Math.min(10, initial.split('\n').length + 1))} placeholder={isFlag ? 'What to practise, for example the shift in bar 40' : 'Write a note'} aria-label={isFlag ? 'What to practise' : 'Note text'} />
      <div className="note-actions">
        {note.id && (
          <button
            className="btn"
            onClick={() => {
              if (isFlag) {
                done.current = true;
                useStore.getState().removeFlags(note.scoreId, [note.id!]);
                setOpenNote(null);
                return;
              }
              if (text.current) text.current.value = '';
              close();
            }}
          >
            Delete
          </button>
        )}
        {isFlag && (
          <button
            className="btn"
            onClick={() => {
              close();
              useStore.getState().updateFlag(note.scoreId, note.id!, { done: Date.now() });
            }}
          >
            Fixed
          </button>
        )}
        <button className="btn btn-primary" onClick={close}>
          Done
        </button>
      </div>
    </div>
  );
}
