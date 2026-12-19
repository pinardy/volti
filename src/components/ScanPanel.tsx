import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { pickFile } from '../files';
import { clean, detectPaper, flatten, loadPhoto, pagesToPdf, toJpeg, type Quad } from '../scan';
import { useStore } from '../store';
import { Icon } from './Icon';

interface Page {
  id: number;
  url: string;
  jpeg: Blob;
  w: number;
  h: number;
}

let nextId = 1;

/** The photo with four corner handles to fit around the sheet of paper. */
function CornerEditor({ photo, quad, onChange }: { photo: HTMLCanvasElement; quad: Quad; onChange(q: Quad): void }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [src] = useState(() => photo.toDataURL('image/jpeg', 0.8));
  const drag = useRef<{ corner: number; pointerId: number } | null>(null);
  const W = photo.width;
  const H = photo.height;

  const toImage = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    return [Math.max(0, Math.min(W, ((e.clientX - r.left) / r.width) * W)), Math.max(0, Math.min(H, ((e.clientY - r.top) / r.height) * H))];
  };

  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    const [x, y] = toImage(e);
    let best = -1;
    let bestD = Infinity;
    for (let c = 0; c < 4; c++) {
      const d = Math.hypot(quad[c * 2] - x, quad[c * 2 + 1] - y);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    const r = svgRef.current!.getBoundingClientRect();
    // Grab the nearest corner when the press is within reach of it (about 44 screen pixels).
    if (bestD <= (44 * W) / r.width) {
      drag.current = { corner: best, pointerId: e.pointerId };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };
  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const [x, y] = toImage(e);
    const next = [...quad] as Quad;
    next[d.corner * 2] = x;
    next[d.corner * 2 + 1] = y;
    onChange(next);
  };
  const up = () => (drag.current = null);
  const r = Math.max(W, H) * 0.018;

  return (
    <svg ref={svgRef} className="scan-editor" viewBox={`0 0 ${W} ${H}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <image href={src} width={W} height={H} />
      <path d={`M0 0H${W}V${H}H0Z M${quad[0]} ${quad[1]}L${quad[6]} ${quad[7]}L${quad[4]} ${quad[5]}L${quad[2]} ${quad[3]}Z`} className="scan-shade" fillRule="evenodd" />
      <polygon points={quad.join(' ')} className="scan-quad" strokeWidth={r * 0.25} />
      {[0, 1, 2, 3].map((c) => (
        <circle key={c} cx={quad[c * 2]} cy={quad[c * 2 + 1]} r={r} className="scan-handle" strokeWidth={r * 0.25} />
      ))}
    </svg>
  );
}

export function ScanPanel() {
  const open = useStore((s) => s.panel === 'scan');
  const { setPanel, importFiles, showToast } = useStore.getState();
  const [queue, setQueue] = useState<File[]>([]);
  const [current, setCurrent] = useState<{ photo: HTMLCanvasElement; quad: Quad } | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [mode, setMode] = useState<'clean' | 'colour'>('clean');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  // Load the next photo in the queue into the corner editor.
  useEffect(() => {
    if (current || !queue.length) return;
    const [file, ...rest] = queue;
    setBusy('Finding the page…');
    loadPhoto(file)
      .then((photo) => setCurrent({ photo, quad: detectPaper(photo) }))
      .catch(() => showToast(`“${file.name}” could not be opened as a picture.`))
      .finally(() => {
        setQueue(rest);
        setBusy(null);
      });
  }, [queue, current, showToast]);

  useEffect(() => {
    if (open) return;
    // Leaving the scanner discards unsaved pages.
    setPages((p) => {
      p.forEach((x) => URL.revokeObjectURL(x.url));
      return [];
    });
    setQueue([]);
    setCurrent(null);
    setName('');
  }, [open]);

  if (!open) return null;

  const addPhotos = async (camera: boolean) => {
    const files = await pickFile('image/*', camera ? 'environment' : undefined);
    if (files.length) setQueue((q) => [...q, ...files]);
  };

  const keep = async () => {
    if (!current) return;
    setBusy('Straightening the page…');
    await new Promise((r) => setTimeout(r, 30));
    try {
      const flat = flatten(current.photo, current.quad);
      if (mode === 'clean') clean(flat);
      const jpeg = await toJpeg(flat, mode === 'clean' ? 0.8 : 0.85);
      // Read the size now: the canvas is released below, before React runs the state update.
      const page: Page = { id: nextId++, url: URL.createObjectURL(jpeg), jpeg, w: flat.width, h: flat.height };
      setPages((p) => [...p, page]);
      flat.width = flat.height = 0;
      current.photo.width = current.photo.height = 0;
      setCurrent(null);
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!pages.length) return;
    setBusy('Saving…');
    try {
      const bytes = await pagesToPdf(pages);
      const title = name.trim() || `Scan ${new Date().toLocaleDateString()}`;
      await importFiles([new File([bytes as BlobPart], `${title}.pdf`, { type: 'application/pdf' })]);
      setPanel(null);
    } finally {
      setBusy(null);
    }
  };

  const fullPhoto = () => {
    if (!current) return;
    const { width: W, height: H } = current.photo;
    setCurrent({ ...current, quad: [0, 0, W, 0, W, H, 0, H] });
  };

  return (
    <div className="scan" role="dialog" aria-label="Scan paper music">
      <div className="overview-head">
        <h2>Scan paper music</h2>
        <button className="icon-btn" aria-label="Close scanner" onClick={() => setPanel(null)}>
          <Icon name="close" />
        </button>
      </div>
      <div className="scan-body">
        <div className="scan-stage">
          {current ? (
            <>
              <CornerEditor photo={current.photo} quad={current.quad} onChange={(quad) => setCurrent({ ...current, quad })} />
              <p className="dialog-note">Drag the corners onto the corners of the sheet.</p>
              <div className="tool-row">
                <div className="segments segments-inline" role="radiogroup" aria-label="Look">
                  <button role="radio" aria-checked={mode === 'clean'} className={mode === 'clean' ? 'is-on' : ''} onClick={() => setMode('clean')}>
                    Clean black and white
                  </button>
                  <button role="radio" aria-checked={mode === 'colour'} className={mode === 'colour' ? 'is-on' : ''} onClick={() => setMode('colour')}>
                    Original colour
                  </button>
                </div>
              </div>
              <div className="tool-row">
                <button className="btn" onClick={fullPhoto}>
                  Use whole photo
                </button>
                <button className="btn" onClick={() => setCurrent(null)}>
                  Skip
                </button>
                <button className="btn btn-primary" onClick={keep} disabled={!!busy}>
                  Add page {pages.length + 1}
                </button>
              </div>
            </>
          ) : (
            <div className="scan-start">
              <Icon name="camera" size={40} />
              <p>{pages.length ? 'Photograph the next page, or save the score.' : 'Lay the page flat in good light and photograph it from above. You can add as many pages as you need.'}</p>
              <div className="tool-row">
                <button className="btn btn-primary btn-large" onClick={() => addPhotos(true)}>
                  Take photo
                </button>
                <button className="btn btn-large" onClick={() => addPhotos(false)}>
                  Choose photos
                </button>
              </div>
            </div>
          )}
          {busy && <p className="scan-busy" role="status">{busy}</p>}
        </div>
        <aside className="scan-pages" aria-label="Scanned pages">
          {pages.length ? (
            <ol>
              {pages.map((p, i) => (
                <li key={p.id}>
                  <img src={p.url} alt={`Page ${i + 1}`} />
                  <span>{i + 1}</span>
                  <button
                    className="icon-btn"
                    aria-label={`Remove page ${i + 1}`}
                    onClick={() => {
                      URL.revokeObjectURL(p.url);
                      setPages((all) => all.filter((x) => x.id !== p.id));
                    }}
                  >
                    <Icon name="trash" size={18} />
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="empty">Pages you add appear here.</p>
          )}
          <label className="scan-name">
            Title
            <input value={name} onChange={(e) => setName(e.currentTarget.value)} placeholder="For example Violin part" />
          </label>
          <button className="btn btn-primary" disabled={!pages.length || !!busy} onClick={save}>
            Save as score
          </button>
        </aside>
      </div>
    </div>
  );
}
