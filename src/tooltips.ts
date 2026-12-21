/**
 * Name labels for buttons that only show an icon. A mouse gets one after a
 * short hover; a finger or stylus gets one by pressing and holding, and that
 * press does not also activate the button.
 *
 * The text is the button's `data-tip`, or else the first sentence of its
 * `aria-label`, followed by its key when it has one.
 */
const TARGETS = '.icon-btn, .tab-add, .tab-close, .tab-list, .swatch, .size-btn, .stamp-btn, [data-tip], [aria-keyshortcuts]';
const HOVER_MS = 550;
const HOLD_MS = 500;
const LINGER_MS = 1500;

export function installTooltips() {
  const tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.appendChild(tip);

  let timer = 0;
  let hovered: Element | null = null;
  let held = false;
  let downAt = { x: 0, y: 0 };

  const labelOf = (el: Element) => {
    const label = el.getAttribute('data-tip') ?? (el.getAttribute('aria-label') ?? '').split('. ')[0];
    // A key that does the same, for a tablet with a keyboard.
    const key = el.getAttribute('aria-keyshortcuts');
    return label && key ? `${label} (${key})` : label;
  };

  const show = (el: Element) => {
    const label = labelOf(el);
    if (!label || !el.isConnected) return;
    tip.textContent = label;
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const below = r.top < window.innerHeight / 2;
    const x = Math.max(8, Math.min(window.innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2));
    tip.style.left = `${x}px`;
    tip.style.top = `${below ? r.bottom + 8 : r.top - t.height - 8}px`;
  };

  const hide = () => {
    window.clearTimeout(timer);
    tip.hidden = true;
  };

  const target = (e: Event) => (e.target instanceof Element ? e.target.closest(TARGETS) : null);

  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = target(e);
    if (el === hovered) return;
    hide();
    hovered = el;
    if (el) timer = window.setTimeout(() => show(el), HOVER_MS);
  });

  document.addEventListener(
    'pointerdown',
    (e) => {
      hide();
      held = false;
      if (e.pointerType === 'mouse') return;
      const el = target(e);
      if (!el) return;
      downAt = { x: e.clientX, y: e.clientY };
      timer = window.setTimeout(() => {
        held = true;
        show(el);
      }, HOLD_MS);
    },
    true,
  );

  // A finger that moves is dragging or scrolling, not asking what a button is.
  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse' && !held && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 8) window.clearTimeout(timer);
    },
    true,
  );

  const release = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    window.clearTimeout(timer);
    if (!held) return;
    held = false;
    // The press was a question, so the click that follows it is dropped.
    const swallow = (ev: Event) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener('click', swallow, true), 80);
    timer = window.setTimeout(hide, LINGER_MS);
  };
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
  document.addEventListener('keydown', hide, true);
  document.addEventListener('scroll', hide, true);
}
