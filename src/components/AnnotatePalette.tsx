import { useBackCloses } from '../back';
import { polylineD } from '../geometry';
import { STAMPS, STAMP_GROUPS, stampFontCss, type StampDef } from '../stamps';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ownKind, ownStamp, stampPreview } from '../ownStamps';
import { gestures } from '../gestures';
import { ERASER_RADII, HIGHLIGHT_COLORS, HIGHLIGHT_WIDTHS, INK_COLORS, MIN_OPACITY, PEN_WIDTHS, SIZE_NAMES, STAMP_SIZES, TEXT_SIZES, WHITEOUT_WIDTHS, isFading, isSized, takesColour, useStore, type FadingTool, type SizedTool } from '../store';
import { shapePoints } from '../geometry';
import { DEFAULT_LAYER, MARK_SCALE_MAX, MARK_SCALE_MIN, layersOf, toolKey, type CustomStamp, type EraserMode, type PaletteDock, type ShapeKind, type Tool } from '../types';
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

type ToolDef = { tool: Tool; icon: IconName; label: string; short?: string };

/** The tools for a quick mark. They never move, so the hand finds them without looking. */
const QUICK_TOOLS: ToolDef[] = [
  { tool: 'pen', icon: 'pen', label: 'Pen' },
  { tool: 'highlighter', icon: 'highlighter', label: 'Highlighter' },
  { tool: 'eraser', icon: 'eraser', label: 'Eraser' },
];

/** The rest live in the More menu, by what they are for. The one used last keeps a place on the palette. */
const TOOL_GROUPS: { id: string; name: string; tools: ToolDef[] }[] = [
  {
    id: 'mark',
    name: 'Mark the page',
    tools: [
      { tool: 'stamp', icon: 'stamp', label: 'Stamps' },
      { tool: 'text', icon: 'text', label: 'Text' },
      { tool: 'note', icon: 'note', label: 'Note' },
      { tool: 'tempo', icon: 'metronome', label: 'Tempo mark', short: 'Tempo' },
      { tool: 'shape', icon: 'shape', label: 'Lines and shapes', short: 'Shapes' },
      { tool: 'whiteout', icon: 'whiteout', label: 'White-out' },
      { tool: 'select', icon: 'lasso', label: 'Select' },
      { tool: 'snip', icon: 'snip', label: 'Copy part of the page', short: 'Copy bars' },
    ],
  },
  {
    id: 'setup',
    name: 'Set up the score',
    tools: [
      { tool: 'link', icon: 'link', label: 'Jump link' },
      { tool: 'cut', icon: 'cut', label: 'Cut a passage', short: 'Cut' },
      { tool: 'carry', icon: 'turn', label: 'Turn early: bring bars to the next page', short: 'Turn early' },
      { tool: 'place', icon: 'goto', label: 'Mark bars and letters', short: 'Bars, letters' },
    ],
  },
];
const EXTRA_TOOLS = TOOL_GROUPS.flatMap((g) => g.tools);

const DOCKS: { dock: PaletteDock; label: string }[] = [
  { dock: 'left', label: 'Left' },
  { dock: 'bottom', label: 'Bottom' },
  { dock: 'right', label: 'Right' },
];

/** A session the stylus started ends by itself after this long with nothing touched. */
const IDLE_MS = 8000;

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
  eraser: 'Drag over markings to remove them. Tap a jump link to delete it. A stylus with a side button or an eraser end erases with any tool: hold the button, or turn the stylus over.',
  shape: 'Drag to draw. Lines and hairpins snap level when nearly straight. The pen and highlighter do it too: draw a line, arrow, box or circle, then hold still.',
  select: 'Circle markings to select them, or tap one. Drag to move, pull the round handle to resize, tap a colour to recolour. Save as stamp keeps a drawing for reuse.',
  snip: 'Drag a box around bars to copy them, markings included. Then paste them on another page, or send them as a picture.',
  text: 'Tap the page to type. Return starts a new line, tap anywhere else to finish. Drag text to move it, tap it to edit.',
  note: 'Tap the page to write a note. It folds into a small icon that opens with a tap. Drag a note to move it.',
  stamp: 'Tap the page to place the stamp. Drag a stamp to move it.',
  cut: 'Drag a box over what is not played. A page that is cut whole is skipped when you turn. To play it again, erase the box or tap the button here.',
  carry: 'For a page turn with no hand free. Find a rest a little earlier and box the bars from there to the end of the page, one box for each line. They also show at the top of the next page: turn at the rest and read on.',
  place: 'Tap a rehearsal letter or the first bar of a page, and type what it is. Tap the next one straight away. Then go there by name with G, or the arrow by the page number.',
  link: 'Tap where the jump starts, for example at a repeat sign or D.S.',
  whiteout: 'Paint over what is printed, then write on top. The PDF is not changed, and the eraser brings it back.',
  tempo: 'Tap the page where a tempo starts, and set it. While reading, a tap on the mark starts the metronome at that tempo, and another stops it. Tap a mark to change it, drag it to move it.',
};

/** A stamp of your own, as small as its button. What is too pale to show there gets a dark edge. */
function OwnGlyph({ stamp }: { stamp: CustomStamp }) {
  const edge = `edge${useId().replace(/\W/g, '')}`;
  const { box, perPx, faint, plain } = useMemo(() => stampPreview(stamp, 34, 29), [stamp]);
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  return (
    <svg viewBox={`${box.x0} ${box.y0} ${w} ${h}`} width={34} height={29} aria-hidden="true">
      {faint.length > 0 && (
        <>
          <filter id={edge} filterUnits="userSpaceOnUse" x={box.x0} y={box.y0} width={w} height={h}>
            <feMorphology in="SourceAlpha" operator="dilate" radius={perPx} result="wide" />
            <feFlood floodColor="#3d4047" />
            <feComposite in2="wide" operator="in" />
            <feMerge>
              <feMergeNode />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <g className="own-edge" filter={`url(#${edge})`}>
            {faint.map((i) => (
              <ItemView key={i.id} item={i} />
            ))}
          </g>
        </>
      )}
      {plain.map((i) => (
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
      ) : tool === 'whiteout' ? (
        // A strip of paper with an edge, so that it shows on a light card as on a dark one.
        <g fill="none" strokeLinecap="round">
          <path d="M-13 0 H13" stroke="currentColor" strokeOpacity={0.55} strokeWidth={WHITEOUT_WIDTHS[n] * 0.75 + 2} />
          <path d="M-13 0 H13" stroke="#fff" strokeWidth={WHITEOUT_WIDTHS[n] * 0.75} />
        </g>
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

const TOOL_NAMES: Record<SizedTool, string> = { pen: 'Pen', highlighter: 'Highlighter', eraser: 'Eraser', shape: 'Line', text: 'Text', stamp: 'Stamp', whiteout: 'White-out' };

/**
 * A card that opens from a palette button, on the side of it that faces the page:
 * above a palette at the bottom, beside one at the left or right.
 */
function Popover({ anchor, dock, onClose, className, label, role, children }: { anchor: HTMLElement; dock: PaletteDock; onClose(): void; className: string; label: string; role: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; arrow: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current!;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const inX = (x: number) => Math.max(8, Math.min(window.innerWidth - w - 8, x));
      const inY = (y: number) => Math.max(8, Math.min(window.innerHeight - h - 8, y));
      const next =
        dock === 'bottom'
          ? { left: inX(r.left + r.width / 2 - w / 2), top: inY(r.top - h - 10), arrow: 0 }
          : { left: inX(dock === 'left' ? r.right + 10 : r.left - w - 10), top: inY(r.top + r.height / 2 - h / 2), arrow: 0 };
      const centre = dock === 'bottom' ? r.left + r.width / 2 - next.left : r.top + r.height / 2 - next.top;
      next.arrow = Math.max(16, Math.min((dock === 'bottom' ? w : h) - 16, centre));
      setAt((now) => (now && now.left === next.left && now.top === next.top && now.arrow === next.arrow ? now : next));
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [anchor, dock]);

  useEffect(() => {
    // A tap anywhere else closes it. The button that opened it toggles it itself.
    const away = (e: PointerEvent) => {
      const target = e.target as Element;
      if (ref.current?.contains(target) || anchor.contains(target)) return;
      onClose();
      // On the page that tap only closes the card: it must not also draw a dot or turn the page.
      if (target.closest?.('.stage') && !target.closest('.palette-wrap')) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    // Caught before the app's own keys, so Escape closes only this.
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      onClose();
      anchor.focus();
    };
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [anchor, onClose]);

  return (
    <div ref={ref} className={`pop pop-${dock} ${className}`} role={role} aria-label={label} style={at ? ({ left: at.left, top: at.top, '--arrow': `${at.arrow}px` } as React.CSSProperties) : { visibility: 'hidden' }}>
      {children}
    </div>
  );
}

/**
 * Every colour and size for the chosen tool, opened by tapping the tool again, the size button,
 * or the colour in use. A colour chosen here takes that colour's place on the palette.
 */
function SizePicker({ tool, onClose }: { tool: SizedTool; onClose(): void }) {
  const size = useStore((s) => s.sizes[tool]);
  // Black ink would vanish on the dark card, so it previews in the text colour.
  const color = useStore((s) => (tool === 'highlighter' ? s.highlightColor : tool === 'eraser' || s.inkColor === INK_COLORS[0] ? 'currentColor' : s.inkColor));
  const chosen = useStore((s) => (tool === 'highlighter' ? s.highlightColor : s.inkColor));
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    // The arrows step through the sizes instead of turning the page.
    const key = (e: KeyboardEvent) => {
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      const choices = [...(ref.current?.querySelectorAll<HTMLElement>('.size-choice') ?? [])];
      const at = choices.indexOf(document.activeElement as HTMLElement);
      if (!step || at < 0) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      choices[Math.max(0, Math.min(choices.length - 1, at + step))].focus();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  return (
    <>
      {takesColour(tool) && (
        <div className="size-picker-colours" role="radiogroup" aria-label="Colour">
          <Swatches colors={tool === 'highlighter' ? HIGHLIGHT_COLORS : INK_COLORS} chosen={chosen} />
        </div>
      )}
      <div className="size-picker-sizes" role="radiogroup" aria-label={`${TOOL_NAMES[tool]} size`} ref={ref}>
        {SIZE_NAMES.map((name, n) => (
          <button key={n} role="radio" aria-checked={size === n} aria-label={name} className={`size-choice${size === n ? ' is-on' : ''}`} onClick={() => {
              useStore.getState().setSize(n);
              onClose();
            }}
          >
            <SizePreview tool={tool} n={n} color={color} />
          </button>
        ))}
      </div>
      {isFading(tool) && <Opacity tool={tool} />}
    </>
  );
}

/** How strongly the tool's lines show: a light pencil mark, or a highlight that barely tints the page. */
function Opacity({ tool }: { tool: FadingTool }) {
  const opacity = useStore((s) => s.opacities[tool]);
  return (
    <label className="slider-row size-picker-opacity">
      <span>Opacity</span>
      <Slider min={MIN_OPACITY} max={1} step={0.05} value={opacity} aria-label={`${TOOL_NAMES[tool]} opacity`} onChange={(e) => useStore.getState().setOpacity(Number(e.currentTarget.value))} />
      <output>{Math.round(opacity * 100)}%</output>
    </label>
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
        <button key={c} className={`swatch${chosen === c ? ' is-on' : ''}`} role="radio" aria-checked={chosen === c} aria-label={COLOR_NAMES[c] ?? `Your colour ${c}`} style={{ '--swatch': c } as React.CSSProperties} onClick={() => useStore.getState().assignColor(c)} />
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

/** The tools kept off the palette, and the settings of the palette itself. */
function MoreMenu({ onClose }: { onClose(): void }) {
  const tool = useStore((s) => s.tool);
  const hasClipboard = useStore((s) => !!s.clipboard);
  const fingerDraws = useStore((s) => !s.settings.stylusOnly);
  const dock = useStore((s) => s.settings.paletteDock);
  const layerName = useStore((s) => {
    const score = s.activeId ? s.scores[s.activeId] : null;
    if (!score) return '';
    const id = score.activeLayer ?? DEFAULT_LAYER;
    return layersOf(score).find((l) => l.id === id)?.name ?? '';
  });
  const { setTool, paste, setPanel, updateSettings } = useStore.getState();
  return (
    <>
      {TOOL_GROUPS.map(({ id, name, tools }) => (
        <div key={id} className="tool-group" role="group" aria-labelledby={`tools-${id}`}>
          <h3 id={`tools-${id}`}>{name}</h3>
          <div className={`tool-tiles tool-tiles-${id}`}>
            {tools.map(({ tool: t, icon, label, short }) => (
              <button key={t} className={`tool-tile${tool === t ? ' is-on' : ''}`} aria-label={label} aria-pressed={tool === t} aria-keyshortcuts={toolKey(t)} onClick={() => (tool === t ? onClose() : setTool(t))}>
                <Icon name={icon} />
                <span>{short ?? label}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      <hr />
      <button
        className="menu-item"
        role="menuitem"
        disabled={!hasClipboard}
        onClick={() => {
          paste();
          onClose();
        }}
      >
        <span className="menu-icon">
          <Icon name="paste" size={20} />
        </span>
        <span className="menu-text">
          Paste
          <small>{hasClipboard ? 'Onto this page' : 'Nothing copied yet'}</small>
        </span>
      </button>
      <button
        className="menu-item"
        role="menuitem"
        onClick={() => {
          setPanel('layers');
          onClose();
        }}
      >
        <span className="menu-icon">
          <Icon name="layers" size={20} />
        </span>
        <span className="menu-text">
          Layers and sharing
          <small>Drawing on {layerName}</small>
        </span>
      </button>
      <button className="menu-item" role="menuitemcheckbox" aria-checked={fingerDraws} onClick={() => updateSettings({ stylusOnly: fingerDraws })}>
        <span className="menu-icon">
          <Icon name="finger" size={20} />
        </span>
        <span className="menu-text">
          Draw with a finger
          <small>When off, only a stylus marks the page</small>
        </span>
        <span className={`switch${fingerDraws ? ' is-on' : ''}`} aria-hidden="true" />
      </button>
      <MarkSize />
      <div className="menu-field" role="radiogroup" aria-label="Where the palette sits">
        <span>Palette</span>
        <div className="segments segments-inline">
          {DOCKS.map(({ dock: d, label }) => (
            <button key={d} role="radio" aria-checked={dock === d} className={dock === d ? 'is-on' : ''} onClick={() => updateSettings({ paletteDock: d })}>
              {label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

/** The stamps used lately, with the full set one tap away, so the tray covers little of the page. Stamps of your own come first in the full set. */
function StampTray() {
  const stampKind = useStore((s) => s.stampKind);
  const recent = useStore((s) => s.recentStamps);
  const customStamps = useStore((s) => s.customStamps);
  const [all, setAll] = useState(false);
  // Tidying up your own stamps: a tap on one removes it. (Pressing and holding a stamp shows its name, as on every button.)
  const [editing, setEditing] = useState(false);
  const removing = all && editing && customStamps.length > 0;
  const close = () => {
    setAll(false);
    setEditing(false);
  };
  useBackCloses(all, close);
  const { setStampKind, deleteCustomStamp } = useStore.getState();

  const button = (kind: string, closes: boolean) => {
    const own = ownStamp(customStamps, kind);
    const def = STAMPS.find((s) => s.kind === kind);
    const name = own?.name ?? def?.name;
    if (!name) return null;
    return (
      <button
        key={kind}
        className={`stamp-btn${own ? ' stamp-own' : ''}${stampKind === kind ? ' is-on' : ''}`}
        role="radio"
        aria-checked={stampKind === kind}
        aria-label={name}
        data-tip={name}
        onClick={() => {
          setStampKind(kind);
          if (closes) close();
        }}
      >
        {own ? <OwnGlyph stamp={own} /> : <StampGlyph def={def!} />}
      </button>
    );
  };

  // The chosen stamp is always in the row, also when it was chosen before recents were kept.
  const row = recent.includes(stampKind) ? recent : [...recent, stampKind];

  return (
    <div className={`tray tray-stamps${all ? ' is-open' : ''}`}>
      {all && (
        <div className="stamp-all" role="radiogroup" aria-label="All stamps">
          <div className="stamp-group stamp-group-own">
            <span className="stamp-group-name">Yours</span>
            {customStamps.map((c) =>
              removing ? (
                <button key={c.id} className="stamp-btn stamp-own is-removing" aria-label={`Remove ${c.name}`} data-tip={`Remove ${c.name}`} onClick={() => deleteCustomStamp(c.id)}>
                  <OwnGlyph stamp={c} />
                  <span className="stamp-remove" aria-hidden="true">
                    <Icon name="close" size={12} />
                  </span>
                </button>
              ) : (
                button(ownKind(c.id), true)
              ),
            )}
            {customStamps.length > 0 && (
              <button className={`chip${removing ? ' is-on' : ''}`} aria-label={removing ? 'Done editing your stamps' : 'Edit your stamps'} aria-pressed={removing} onClick={() => setEditing(!removing)}>
                {removing ? 'Done' : 'Edit'}
              </button>
            )}
            <span className="stamp-own-note">{removing ? 'Tap a stamp to remove it.' : customStamps.length ? '' : 'None yet. Select something you drew, then tap Save as stamp.'}</span>
          </div>
          {STAMP_GROUPS.map((group) => (
            <div className="stamp-group" key={group}>
              <span className="stamp-group-name">{group}</span>
              {STAMPS.filter((s) => s.group === group).map((def) => button(def.kind, true))}
            </div>
          ))}
        </div>
      )}
      <div className="stamp-recent" role="radiogroup" aria-label="Recent stamps">
        {row.map((kind) => button(kind, false))}
        <button className="chip" aria-expanded={all} onClick={() => (all ? close() : setAll(true))}>
          {all ? 'Fewer' : 'All'}
        </button>
      </div>
    </div>
  );
}

/** A stylus-started session ends by itself once nothing has been touched for a while. */
function useIdleExit(busy: boolean) {
  const quick = useStore((s) => s.quickInk);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  useEffect(() => {
    if (!quick) return;
    let timer = 0;
    let armedAt = 0;
    const down = new Set<number>();
    const arm = () => {
      armedAt = performance.now();
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const s = useStore.getState();
        const typing = !!document.activeElement?.closest('input, textarea, select');
        if (down.size || busyRef.current || s.selection || s.pendingLink || s.tempoEdit || typing) arm();
        else s.endQuickInk();
      }, IDLE_MS);
    };
    const press = (e: PointerEvent) => {
      down.add(e.pointerId);
      arm();
    };
    const release = (e: PointerEvent) => {
      down.delete(e.pointerId);
      arm();
    };
    // A stylus hovering over the page is about to write.
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'pen' && performance.now() - armedAt > 400) arm();
    };
    arm();
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('pointerup', release, true);
    document.addEventListener('pointercancel', release, true);
    document.addEventListener('pointermove', move, true);
    document.addEventListener('keydown', arm, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('pointerup', release, true);
      document.removeEventListener('pointercancel', release, true);
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('keydown', arm, true);
    };
  }, [quick]);
}

/**
 * Undo without reaching for the palette: a tap on the page with two fingers takes back the last
 * change, a tap with three brings it back. The hand that is not holding the stylus does it.
 */
function useTapUndo() {
  useEffect(() => {
    const down = new Map<number, { x: number; y: number }>();
    let tap: { at: number; most: number; widest: number; ok: boolean } | null = null;
    const press = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      if (!down.size) tap = { at: performance.now(), most: 0, widest: 0, ok: true };
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!tap) return;
      tap.most = Math.max(tap.most, down.size);
      tap.widest = Math.max(tap.widest, e.width, e.height);
      const target = e.target as Element;
      // Only on the page, and never from a palm that lands beside a working stylus.
      if (!target.closest?.('.stage') || target.closest('.palette-wrap, .sel-actions, .loupe, input, form') || gestures.isPalm('touch')) tap.ok = false;
    };
    const move = (e: PointerEvent) => {
      const from = down.get(e.pointerId);
      if (!from || !tap) return;
      tap.widest = Math.max(tap.widest, e.width, e.height);
      // Fingers that travel are zooming or moving the page.
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > 12) tap.ok = false;
    };
    const release = (e: PointerEvent) => {
      if (!down.delete(e.pointerId) || !tap) return;
      if (e.type === 'pointercancel') tap.ok = false;
      if (down.size) return;
      const { at, most, widest, ok } = tap;
      tap = null;
      const s = useStore.getState();
      if (!ok || most < 2 || most > 3 || !gestures.isFingertip(widest, performance.now() - at) || !s.activeId) return;
      const history = s.history[s.activeId];
      if (most === 2 && history?.undo.length) {
        s.undo();
        s.showToast('Undone');
      } else if (most === 3 && history?.redo.length) {
        s.redo();
        s.showToast('Redone');
      }
    };
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', release, true);
    document.addEventListener('pointercancel', release, true);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', release, true);
      document.removeEventListener('pointercancel', release, true);
    };
  }, []);
}

/**
 * A small tab at the palette's edge that brings the palette back without drawing, to change tool
 * before the next mark. Only someone marking with a stylus sees it, and only while the bars are
 * hidden: with the bars showing, Annotate is right there.
 */
export function PaletteHandle() {
  const wanted = useStore((s) => !!s.activeId && !s.annotating && !s.locked && !s.barsVisible && !s.pendingLink && s.settings.penStarts);
  const dock = useStore((s) => s.settings.paletteDock);
  const [penUsed, setPenUsed] = useState(gestures.lastPenAt !== -Infinity);
  useEffect(() => gestures.onPenDown(() => setPenUsed(true)), []);
  if (!wanted || !penUsed) return null;
  return (
    // Opens as the stylus would: the bars stay hidden, the page stays put, and the palette leaves again by itself.
    <button className={`palette-handle handle-${dock}`} aria-label="Show the annotation tools" data-tip="Annotation tools" onClick={() => useStore.getState().startQuickInk()}>
      <span>
        <Icon name="pen" size={15} />
      </span>
    </button>
  );
}

/** Cut the page on screen whole, or play it again. */
function CutTray() {
  const scoreId = useStore((s) => s.activeId);
  const score = useStore((s) => (s.activeId ? s.scores[s.activeId] : null));
  const page = useStore((s) => (s.activeId ? s.positions[s.activeId]?.page : 1)) ?? 1;
  const spread = useStore((s) => s.spread);
  if (!score || !scoreId) return null;
  const left = page - ((page - 1) % 2);
  const pages = spread ? [left, left + 1].filter((p) => p <= score.pageCount) : [page];
  return (
    <div className="tray">
      {pages.map((p) => {
        const cut = !!score.cutPages?.includes(p);
        return (
          <button key={p} className={`chip${cut ? ' is-on' : ''}`} aria-pressed={cut} onClick={() => useStore.getState().setPageCut(scoreId, p, !cut, true)}>
            {cut ? `Play page ${p} again` : `Cut all of page ${p}`}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The annotation tools, floating over the page at whichever edge suits the hand. Nothing on it
 * moves or disappears when the tool changes: what a tool cannot use is only dimmed.
 */
export function AnnotatePalette() {
  const tool = useStore((s) => s.tool);
  const lastExtra = useStore((s) => s.lastExtra);
  // While the stylus side button is held the eraser lights up instead of the chosen tool.
  const penErasing = useStore((s) => s.penErasing);
  const inkColor = useStore((s) => s.inkColor);
  const highlightColor = useStore((s) => s.highlightColor);
  const size = useStore((s) => (isSized(s.tool) ? s.sizes[s.tool] : 2));
  const shapeKind = useStore((s) => s.shapeKind);
  const eraserMode = useStore((s) => s.eraserMode);
  const dock = useStore((s) => s.settings.paletteDock);
  const history = useStore((s) => (s.activeId ? s.history[s.activeId] : undefined));
  const { setTool, setShapeKind, setEraserMode, undo, redo, setColor, setAnnotating } = useStore.getState();

  const highlighting = tool === 'highlighter';
  const current = highlighting ? highlightColor : inkColor;
  // With markings selected, a colour is for them.
  const selected = useStore((s) => !!s.selection);
  const coloured = tool === 'select' ? selected : takesColour(tool);
  // Three colours within reach, in places that never move. Each holds whatever colour was last chosen for it from the full set.
  const quickColors = [...useStore((s) => (highlighting ? s.highlightSlots : s.inkSlots))];
  // A colour restored from somewhere else shows in the last place while it is in use.
  if (!quickColors.includes(current)) quickColors[quickColors.length - 1] = current;

  // The card that is open, and the button it hangs from.
  const [pop, setPop] = useState<{ kind: 'sizes' | 'more'; anchor: HTMLElement } | null>(null);
  const toggle = (kind: 'sizes' | 'more', anchor: HTMLElement) => setPop((open) => (open?.kind === kind && open.anchor === anchor ? null : { kind, anchor }));
  const closePop = useRef(() => setPop(null)).current;
  useBackCloses(pop !== null, closePop);
  useEffect(() => setPop(null), [tool]);
  useIdleExit(pop !== null);
  useTapUndo();

  // A palm resting beside the stylus must not press a button. The stylus itself always may.
  const palm = useRef(false);

  const toolButton = ({ tool: t, icon, label }: ToolDef) => (
    <button
      key={t}
      className={`icon-btn${(penErasing ? t === 'eraser' : tool === t) ? ' is-on' : ''}`}
      aria-label={tool === t && isSized(t) ? `${label}. Tap again for sizes` : label}
      aria-pressed={tool === t}
      aria-keyshortcuts={toolKey(t)}
      aria-expanded={tool === t && isSized(t) ? pop?.kind === 'sizes' : undefined}
      // Tapping the tool you already have opens its sizes.
      onClick={(e) => (tool === t && isSized(t) ? toggle('sizes', e.currentTarget) : setTool(t))}
    >
      <Icon name={icon} />
    </button>
  );

  const hint = HINTS[tool];

  return (
    <div
      className={`palette-wrap dock-${dock}`}
      onPointerDownCapture={(e) => (palm.current = gestures.isPalm(e.pointerType))}
      onClickCapture={(e) => {
        if (!palm.current) return;
        palm.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      {/* Tool options sit against the palette, not across the top of the music. */}
      <div className="palette-side">
        {hint && (
          <p key={tool} className="annotate-hint">
            {hint}
          </p>
        )}
        {tool === 'stamp' && <StampTray />}
        {tool === 'shape' && (
          <div className="tray tray-shapes" role="radiogroup" aria-label="Shape">
            {SHAPES.map(({ kind, label }) => (
              <button key={kind} className={`stamp-btn${shapeKind === kind ? ' is-on' : ''}`} role="radio" aria-checked={shapeKind === kind} aria-label={label} data-tip={label} onClick={() => setShapeKind(kind)}>
                <ShapeGlyph kind={kind} />
              </button>
            ))}
          </div>
        )}
        {tool === 'cut' && <CutTray />}
        {tool === 'eraser' && (
          <div className="tray">
            <div className="segments segments-inline" role="radiogroup" aria-label="Eraser">
              {ERASERS.map(({ mode, label }) => (
                <button key={mode} role="radio" aria-checked={eraserMode === mode} className={eraserMode === mode ? 'is-on' : ''} onClick={() => setEraserMode(mode)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="palette" role="toolbar" aria-label="Annotation tools" aria-orientation={dock === 'bottom' ? 'horizontal' : 'vertical'}>
        {QUICK_TOOLS.map(toolButton)}
        {toolButton(EXTRA_TOOLS.find((t) => t.tool === lastExtra) ?? EXTRA_TOOLS[0])}
        <button className={`icon-btn${pop?.kind === 'more' ? ' is-on' : ''}`} aria-label="More tools and palette options" data-tip="More tools" aria-expanded={pop?.kind === 'more'} onClick={(e) => toggle('more', e.currentTarget)}>
          <Icon name="more" />
        </button>
        <span className="palette-rule" />
        <button className="icon-btn" aria-label="Undo" data-tip="Undo. Or tap the page with two fingers" disabled={!history?.undo.length} onClick={() => undo('button')}>
          <Icon name="undo" />
        </button>
        <button className="icon-btn" aria-label="Redo" data-tip="Redo. Or tap the page with three fingers" disabled={!history?.redo.length} onClick={redo}>
          <Icon name="redo" />
        </button>
        <span className="palette-rule" />
        <div className="palette-colours" role="radiogroup" aria-label="Colour">
          {quickColors.map((c, i) => {
            const on = coloured && current === c;
            const name = COLOR_NAMES[c] ?? `Your colour ${c}`;
            return (
              <button
                key={i}
                className={`swatch${on ? ' is-on' : ''}`}
                role="radio"
                aria-checked={on}
                aria-keyshortcuts={String(i + 1)}
                aria-label={on && isSized(tool) ? `${name}. Tap again to change this colour` : name}
                data-tip={on && isSized(tool) ? `${name}. Tap again to change` : undefined}
                aria-expanded={on && isSized(tool) ? pop?.kind === 'sizes' : undefined}
                disabled={!coloured}
                style={{ '--swatch': c } as React.CSSProperties}
                // Like a tool, the colour you already have opens the full set, and what you choose there goes in this place.
                // With markings selected there is no full set to open, and the colour in use may not be theirs yet.
                onClick={(e) => (on && isSized(tool) ? toggle('sizes', e.currentTarget) : setColor(c))}
              />
            );
          })}
        </div>
        <button
          className={`size-btn${pop?.kind === 'sizes' ? ' is-on' : ''}`}
          aria-label={`Sizes and all colours. Size: ${SIZE_NAMES[size]}`}
          aria-expanded={pop?.kind === 'sizes'}
          data-tip={`Size: ${SIZE_NAMES[size]}. All colours`}
          disabled={!isSized(tool)}
          onClick={(e) => toggle('sizes', e.currentTarget)}
        >
          <span style={{ width: 4 + size * 4, height: 4 + size * 4, ...(coloured ? { '--dot': current === INK_COLORS[0] ? 'var(--text)' : current } : {}) } as React.CSSProperties} />
        </button>
        <span className="palette-rule" />
        <button className="btn btn-primary palette-done" aria-label="Done annotating" onClick={() => setAnnotating(false)}>
          <Icon name="check" size={20} />
          <span>Done</span>
        </button>
      </div>
      {pop?.kind === 'sizes' && isSized(tool) && (
        <Popover anchor={pop.anchor} dock={dock} onClose={closePop} className="size-picker" role="group" label={`${TOOL_NAMES[tool]} size and colour`}>
          <SizePicker tool={tool} onClose={closePop} />
        </Popover>
      )}
      {pop?.kind === 'more' && (
        <Popover anchor={pop.anchor} dock={dock} onClose={closePop} className="palette-menu" role="menu" label="More tools and palette options">
          <MoreMenu onClose={closePop} />
        </Popover>
      )}
    </div>
  );
}
