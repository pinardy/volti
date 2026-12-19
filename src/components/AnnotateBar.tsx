import { polylineD } from '../geometry';
import { STAMPS, STAMP_GROUPS, stampFontCss, type StampDef } from '../stamps';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ERASER_RADII, HIGHLIGHT_COLORS, HIGHLIGHT_WIDTHS, INK_COLORS, PEN_WIDTHS, SIZE_NAMES, STAMP_SIZES, TEXT_SIZES, isSized, useStore, type SizedTool } from '../store';
import { shapePoints } from '../geometry';
import { DEFAULT_LAYER, MARK_SCALE_MAX, MARK_SCALE_MIN, layersOf, type CustomStamp, type EraserMode, type ShapeKind, type Tool } from '../types';
import { unionBounds } from '../geometry';
import { ItemView } from './Ink';
import { Icon, type IconName } from './Icon';
import { Slider } from './Slider';

/**
 * How big stamps and text are drawn on this score. Printed music comes in many sizes, so
 * one setting per score resizes every stamp and text marking on it, old and new together.
 */
function MarkSize() {
  const scoreId = useStore((s) => s.activeId);
  const scale = useStore((s) => (s.activeId ? (s.scores[s.activeId]?.markScale ?? 1) : 1));
  if (!scoreId) return null;
  const set = (markScale: number) => useStore.getState().updateScore(scoreId, { markScale });
  return (
    <div className="mark-size">
      <label className="slider-row">
        <span>Marking size</span>
        <Slider
          min={MARK_SCALE_MIN}
          max={MARK_SCALE_MAX}
          step={0.05}
          value={scale}
          aria-label="Size of stamps and text on this score"
          onChange={(e) => set(Number(e.currentTarget.value))}
        />
        <output>{Math.round(scale * 100)}%</output>
      </label>
      {scale !== 1 && (
        <button className="chip" onClick={() => set(1)}>
          Reset
        </button>
      )}
    </div>
  );
}

const TOOLS: { tool: Tool; icon: IconName; label: string }[] = [
  { tool: 'pen', icon: 'pen', label: 'Pen' },
  { tool: 'highlighter', icon: 'highlighter', label: 'Highlighter' },
  { tool: 'eraser', icon: 'eraser', label: 'Eraser' },
  { tool: 'shape', icon: 'shape', label: 'Lines and shapes' },
  { tool: 'text', icon: 'text', label: 'Text' },
  { tool: 'stamp', icon: 'stamp', label: 'Stamps' },
  { tool: 'select', icon: 'lasso', label: 'Select' },
  { tool: 'snip', icon: 'snip', label: 'Copy part of the page' },
  { tool: 'link', icon: 'link', label: 'Jump link' },
];

const SHAPES: { kind: ShapeKind; label: string }[] = [
  { kind: 'line', label: 'Line' },
  { kind: 'arrow', label: 'Arrow' },
  { kind: 'cresc', label: 'Crescendo hairpin' },
  { kind: 'dim', label: 'Diminuendo hairpin' },
  { kind: 'rect', label: 'Box' },
  { kind: 'ellipse', label: 'Circle' },
];

function ShapeGlyph({ kind }: { kind: ShapeKind }) {
  const pts = kind === 'rect' || kind === 'ellipse' ? shapePoints(kind, -10, -7, 10, 7) : shapePoints(kind, -11, kind === 'line' || kind === 'arrow' ? 6 : 0, 11, kind === 'line' || kind === 'arrow' ? -6 : 0);
  return (
    <svg viewBox="-13 -11 26 22" width={34} height={29} aria-hidden="true">
      <path d={polylineD(pts)} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const ERASERS: { mode: EraserMode; label: string }[] = [
  { mode: 'whole', label: 'Whole marks' },
  { mode: 'part', label: 'Part of a line' },
];

const HINTS: Record<Tool, string> = {
  pen: '',
  highlighter: '',
  eraser: 'Drag over markings to remove them. Tap a jump link to delete it. Holding the S Pen button erases with any tool.',
  shape: 'Drag to draw. Lines and hairpins snap level when nearly straight.',
  select: 'Circle markings to select them, or tap one. Drag to move, pull the round handle to resize. Save as stamp keeps a drawing for reuse.',
  snip: 'Drag a box around bars to copy them, markings included. Then paste them on another page.',
  text: 'Tap the page to type. Drag text to move it, tap it to edit.',
  stamp: 'Tap the page to place the stamp. Drag a stamp to move it.',
  link: 'Tap where the jump starts, for example at a repeat sign or D.S.',
};

function CustomGlyph({ stamp }: { stamp: CustomStamp }) {
  const b = unionBounds(stamp.items) ?? { x0: -10, y0: -10, x1: 10, y1: 10 };
  const pad = 2;
  return (
    <svg viewBox={`${b.x0 - pad} ${b.y0 - pad} ${b.x1 - b.x0 + pad * 2} ${b.y1 - b.y0 + pad * 2}`} width={34} height={29} aria-hidden="true">
      {stamp.items.map((i) => (
        <ItemView key={i.id} item={i} />
      ))}
    </svg>
  );
}

function StampGlyph({ def }: { def: StampDef }) {
  return (
    <svg viewBox="-13 -11 26 22" width={34} height={29} aria-hidden="true">
      {def.text ? (
        <text x={0} y={4.6} fontSize={def.text.length > 4 ? 8 : 13} textAnchor="middle" fill="currentColor" style={stampFontCss(def.font)}>
          {def.text}
        </text>
      ) : (
        <g fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round">
          {def.lines?.map((line, i) => <path key={i} d={polylineD(line, (def.kind === 'cresc' || def.kind === 'dim') ? 10 : 15)} />)}
        </g>
      )}
    </svg>
  );
}

/** What a size looks like with this tool: a line as thick as the pen, a circle as wide as the eraser, a letter as tall as the text. */
function SizePreview({ tool, n, color }: { tool: SizedTool; n: number; color: string }) {
  const wave = 'M-15 5 C-7 -9 5 13 15 -5';
  return (
    <svg viewBox="-22 -18 44 36" width={44} height={36} aria-hidden="true">
      {tool === 'pen' || tool === 'shape' ? (
        <path d={wave} fill="none" stroke={color} strokeWidth={PEN_WIDTHS[n] * 1.6} strokeLinecap="round" />
      ) : tool === 'highlighter' ? (
        <path d="M-14 0 H14" fill="none" stroke={color} strokeOpacity={0.75} strokeWidth={HIGHLIGHT_WIDTHS[n] * 0.75} strokeLinecap="round" />
      ) : tool === 'eraser' ? (
        <circle r={Math.min(16, ERASER_RADII[n] * 0.8)} fill="none" stroke="currentColor" strokeWidth={1.5} />
      ) : tool === 'text' ? (
        <text y={TEXT_SIZES[n] * 0.42} fontSize={TEXT_SIZES[n] * 1.15} textAnchor="middle" fill={color} style={{ font: `italic ${TEXT_SIZES[n] * 1.15}px var(--score)` }}>
          A
        </text>
      ) : (
        <circle r={STAMP_SIZES[n] * 0.45} fill={color} />
      )}
    </svg>
  );
}

const TOOL_NAMES: Record<SizedTool, string> = { pen: 'Pen', highlighter: 'Highlighter', eraser: 'Eraser', shape: 'Line', text: 'Text', stamp: 'Stamp' };

/** Sizes for the chosen tool, opened by tapping the tool again or the size button, and shown just under it. */
function SizePicker({ tool, anchor, onClose }: { tool: SizedTool; anchor: HTMLElement; onClose(): void }) {
  const size = useStore((s) => s.sizes[tool]);
  // Black ink would vanish on the dark popover, so it previews in the text colour.
  const color = useStore((s) => (tool === 'highlighter' ? s.highlightColor : tool === 'eraser' || s.inkColor === INK_COLORS[0] ? 'currentColor' : s.inkColor));
  const chosen = useStore((s) => (tool === 'highlighter' ? s.highlightColor : s.inkColor));
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; arrow: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const w = ref.current!.offsetWidth;
      const centre = r.left + r.width / 2;
      const left = Math.max(8, Math.min(window.innerWidth - w - 8, centre - w / 2));
      setAt({ left, top: r.bottom + 8, arrow: centre - left });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor]);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    // A tap anywhere else closes it. The button that opened it toggles it itself.
    const away = (e: PointerEvent) => {
      const target = e.target as Element;
      if (ref.current?.contains(target) || anchor.contains(target)) return;
      onClose();
      // On the page that tap only closes the sizes: it must not also draw a dot or turn the page.
      if (target.closest?.('.stage')) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    // Caught before the app's own keys, so Escape closes only this and the arrows do not turn the page.
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        onClose();
        anchor.focus();
        return;
      }
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      const choices = [...(ref.current?.querySelectorAll<HTMLElement>('.size-choice') ?? [])];
      const at = choices.indexOf(document.activeElement as HTMLElement);
      if (!step || at < 0) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      choices[Math.max(0, Math.min(choices.length - 1, at + step))].focus();
    };
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [anchor, onClose]);

  return (
    <div
      ref={ref}
      className="size-picker"
      role="radiogroup"
      aria-label={`${TOOL_NAMES[tool]} size`}
      style={at ? { left: at.left, top: at.top, '--arrow': `${at.arrow}px` } as React.CSSProperties : { visibility: 'hidden' }}
    >
      {/* On a narrow screen the colours live here, so the toolbar fits on one row. */}
      {tool !== 'eraser' && (
        <div className="size-picker-colours" role="radiogroup" aria-label="Colour">
          <Swatches colors={tool === 'highlighter' ? HIGHLIGHT_COLORS : INK_COLORS} chosen={chosen} />
        </div>
      )}
      <div className="size-picker-sizes">
      {SIZE_NAMES.map((name, n) => (
        <button
          key={n}
          role="radio"
          aria-checked={size === n}
          aria-label={name}
          className={`size-choice${size === n ? ' is-on' : ''}`}
          onClick={() => {
            useStore.getState().setSize(n);
            onClose();
          }}
        >
          <SizePreview tool={tool} n={n} color={color} />
        </button>
      ))}
      </div>
    </div>
  );
}

/** The tool's colours, the ones you mixed yourself, and a swatch to mix another. */
function Swatches({ colors, chosen }: { colors: readonly string[]; chosen: string }) {
  const custom = useStore((s) => s.customColors);
  const input = useRef<HTMLInputElement>(null);
  // Only a settled choice is kept: dragging around the colour wheel fires many input events but one change.
  useEffect(() => {
    const el = input.current!;
    const pick = () => useStore.getState().addCustomColor(el.value);
    el.addEventListener('change', pick);
    return () => el.removeEventListener('change', pick);
  }, []);
  const mixed = !colors.includes(chosen) && !custom.includes(chosen);
  return (
    <>
      {[...colors, ...custom.filter((c) => !colors.includes(c))].map((c) => (
        <button key={c} className={`swatch${chosen === c ? ' is-on' : ''}`} role="radio" aria-checked={chosen === c} aria-label={COLOR_NAMES[c] ?? `Your colour ${c}`} style={{ '--swatch': c } as React.CSSProperties} onClick={() => useStore.getState().setColor(c)} />
      ))}
      <label className={`swatch swatch-more${mixed ? ' is-on' : ''}`} aria-label="More colours" data-tip="More colours">
        <input ref={input} type="color" defaultValue={chosen.startsWith('#') && chosen.length === 7 ? chosen : '#3366cc'} />
      </label>
    </>
  );
}

const COLOR_NAMES: Record<string, string> = Object.fromEntries([
  ...INK_COLORS.map((c, i) => [c, ['Black', 'Red', 'Blue', 'Green', 'Purple'][i]]),
  ...HIGHLIGHT_COLORS.map((c, i) => [c, ['Yellow', 'Orange', 'Green', 'Blue', 'Pink'][i]]),
]);

export function AnnotateBar() {
  const tool = useStore((s) => s.tool);
  // While the stylus side button is held the eraser lights up instead of the chosen tool.
  const penErasing = useStore((s) => s.penErasing);
  const inkColor = useStore((s) => s.inkColor);
  const highlightColor = useStore((s) => s.highlightColor);
  const size = useStore((s) => (isSized(s.tool) ? s.sizes[s.tool] : 2));
  const stampKind = useStore((s) => s.stampKind);
  const shapeKind = useStore((s) => s.shapeKind);
  const eraserMode = useStore((s) => s.eraserMode);
  const hasClipboard = useStore((s) => !!s.clipboard);
  const customStamps = useStore((s) => s.customStamps);
  const layerName = useStore((s) => {
    const score = s.activeId ? s.scores[s.activeId] : null;
    if (!score) return '';
    const id = score.activeLayer ?? DEFAULT_LAYER;
    return layersOf(score).find((l) => l.id === id)?.name ?? '';
  });
  const fingerDraws = useStore((s) => !s.settings.stylusOnly);
  const history = useStore((s) => (s.activeId ? s.history[s.activeId] : undefined));
  const { setTool, setStampKind, setShapeKind, setEraserMode, paste, undo, redo, updateSettings, setAnnotating, setPanel, deleteCustomStamp } = useStore.getState();

  const colors = tool === 'highlighter' ? HIGHLIGHT_COLORS : INK_COLORS;
  const current = tool === 'highlighter' ? highlightColor : inkColor;
  const showStyle = tool !== 'eraser' && tool !== 'link' && tool !== 'select' && tool !== 'snip';
  // The button the size picker hangs from, while it is open.
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  const togglePicker = (el: HTMLElement) => setPicker((open) => (open === el ? null : el));
  const closePicker = useRef(() => setPicker(null)).current;
  useEffect(() => setPicker(null), [tool]);

  return (
    <div className="annotate">
      <div className="annotate-row">
       <div className="annotate-tools" role="toolbar" aria-label="Annotation tools">
        <div className="group">
          {TOOLS.map(({ tool: t, icon, label }) => (
            <button
              key={t}
              className={`icon-btn${(penErasing ? t === 'eraser' : tool === t) ? ' is-on' : ''}`}
              aria-label={tool === t && isSized(t) ? `${label}. Tap again for sizes` : label}
              aria-pressed={tool === t}
              aria-expanded={tool === t && isSized(t) ? picker !== null : undefined}
              // Tapping the tool you already have opens its sizes.
              onClick={(e) => (tool === t && isSized(t) ? togglePicker(e.currentTarget) : setTool(t))}
            >
              <Icon name={icon} />
            </button>
          ))}
        </div>
        {showStyle && (
          <div className="group group-colours" role="radiogroup" aria-label="Colour">
            <Swatches colors={colors} chosen={current} />
          </div>
        )}
        {isSized(tool) && (
          <div className="group">
            <button
              className={`size-btn${picker ? ' is-on' : ''}`}
              aria-label={`Size and colour. Size: ${SIZE_NAMES[size]}`}
              aria-expanded={picker !== null}
              data-tip={`Size: ${SIZE_NAMES[size]}`}
              onClick={(e) => togglePicker(e.currentTarget)}
            >
              <span style={{ width: 4 + size * 4, height: 4 + size * 4, ...(showStyle ? { '--dot': current === INK_COLORS[0] ? 'var(--text)' : current } : {}) } as React.CSSProperties} />
            </button>
          </div>
        )}
        {picker && isSized(tool) && <SizePicker tool={tool} anchor={picker} onClose={closePicker} />}
        <div className="group">
          <button className="icon-btn" aria-label="Undo" disabled={!history?.undo.length} onClick={undo}>
            <Icon name="undo" />
          </button>
          <button className="icon-btn" aria-label="Redo" disabled={!history?.redo.length} onClick={redo}>
            <Icon name="redo" />
          </button>
          {hasClipboard && (
            <button className="icon-btn" aria-label="Paste" data-tip="Paste onto this page" onClick={paste}>
              <Icon name="paste" />
            </button>
          )}
        </div>
        <div className="group">
          <button className="btn layer-btn" aria-label={`Layers. Drawing on ${layerName}`} data-tip="Layers and sharing" onClick={() => setPanel('layers')}>
            <Icon name="layers" size={18} />
            <span>{layerName}</span>
          </button>
          <button
            className={`icon-btn${fingerDraws ? ' is-on' : ''}`}
            aria-label="Draw with a finger"
            aria-pressed={fingerDraws}
            data-tip="Draw with a finger. When this is off, only a stylus can mark the page."
            onClick={() => updateSettings({ stylusOnly: fingerDraws })}
          >
            <Icon name="finger" />
          </button>
        </div>
       </div>
        <button className="btn btn-primary annotate-done" onClick={() => setAnnotating(false)}>
          Done
        </button>
      </div>
      {/* Tool options float over the top of the page, so the page does not change size when you switch tools. */}
      <div className="annotate-sub">
      {(tool === 'stamp' || tool === 'text') && <MarkSize />}
      {tool === 'stamp' && (
        <div className="stamp-tray" role="radiogroup" aria-label="Stamp">
          {customStamps.length > 0 && (
            <div className="stamp-group">
              <span className="stamp-group-name">Mine</span>
              {customStamps.map((c) => (
                <button key={c.id} className={`stamp-btn${stampKind === `custom:${c.id}` ? ' is-on' : ''}`} role="radio" aria-checked={stampKind === `custom:${c.id}`} aria-label={c.name} data-tip={c.name} onClick={() => setStampKind(`custom:${c.id}`)}>
                  <CustomGlyph stamp={c} />
                </button>
              ))}
              {stampKind.startsWith('custom:') && (
                <button className="chip" onClick={() => deleteCustomStamp(stampKind.slice(7))}>
                  Delete this stamp
                </button>
              )}
            </div>
          )}
          {STAMP_GROUPS.map((group) => (
            <div className="stamp-group" key={group}>
              <span className="stamp-group-name">{group}</span>
              {STAMPS.filter((s) => s.group === group).map((def) => (
                <button key={def.kind} className={`stamp-btn${stampKind === def.kind ? ' is-on' : ''}`} role="radio" aria-checked={stampKind === def.kind} aria-label={def.name} data-tip={def.name} onClick={() => setStampKind(def.kind)}>
                  <StampGlyph def={def} />
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      {tool === 'shape' && (
        <div className="stamp-tray" role="radiogroup" aria-label="Shape">
          {SHAPES.map(({ kind, label }) => (
            <button key={kind} className={`stamp-btn${shapeKind === kind ? ' is-on' : ''}`} role="radio" aria-checked={shapeKind === kind} aria-label={label} data-tip={label} onClick={() => setShapeKind(kind)}>
              <ShapeGlyph kind={kind} />
            </button>
          ))}
        </div>
      )}
      {tool === 'eraser' && (
        <div className="stamp-tray">
          <div className="segments segments-inline" role="radiogroup" aria-label="Eraser">
            {ERASERS.map(({ mode, label }) => (
              <button key={mode} role="radio" aria-checked={eraserMode === mode} className={eraserMode === mode ? 'is-on' : ''} onClick={() => setEraserMode(mode)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
        {HINTS[tool] && (
          <p key={tool} className="annotate-hint">
            {HINTS[tool]}
          </p>
        )}
      </div>
    </div>
  );
}
