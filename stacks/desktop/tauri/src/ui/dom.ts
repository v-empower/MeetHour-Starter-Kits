// Small DOM helpers for the screens: h() builds elements (like the web kit's js/kit.js), icon() draws a Feather icon,
// and the building blocks every screen uses (cards, buttons, fields, badges, alerts), with the web kit's classes so
// kit.css styles them. No innerHTML with outside text anywhere: texts are text nodes, styles go through the CSSOM (the
// window's Content Security Policy allows no inline styles or scripts).
// The icons' SVG markup (name → inner SVG) from the feather-icons package (MIT licence): the data file only, so no
// library code that probes the global object with eval (which the CSP blocks) ends up in the app.
import icons from 'feather-icons/dist/icons.json';

type Child = Node | string | number | null | undefined | false | Child[];
type Props = Record<string, unknown> | null | undefined;

/**
 * h('button', { class: 'btn', onclick }, 'Text', child, [more]): build an element. Props: class, style (object),
 * on<event> functions, booleans (disabled, hidden ...), value, anything else as an attribute.
 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = String(value);
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    else if (key === 'value' && 'value' in el) (el as HTMLInputElement).value = String(value);
    else if (key === 'checked' && 'checked' in el) (el as HTMLInputElement).checked = Boolean(value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  append(el, children);
  return el;
}

function append(el: Element, children: Child[]): void {
  for (const child of children) {
    if (child == null || child === false || child === '') continue;
    if (Array.isArray(child)) append(el, child);
    else el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/** Replace an element's content. */
export function mount<T extends Element>(el: T, ...children: Child[]): T {
  el.replaceChildren();
  append(el, children);
  return el;
}

const SVG = 'http://www.w3.org/2000/svg';

/** A Feather icon (stroke follows the text colour); unknown names draw a circle. */
export function icon(name: string, size = 22, label?: string): HTMLSpanElement {
  const svg = document.createElementNS(SVG, 'svg');
  const attrs: Record<string, string | number> = {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: `feather feather-${name}`, focusable: 'false',
  };
  for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, String(v));
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else svg.setAttribute('aria-hidden', 'true');
  // The markup is built into the app, never from a server.
  const all = icons as Record<string, string>;
  const markup = all[name] ?? all.circle;
  const parsed = new DOMParser().parseFromString(`<svg xmlns="${SVG}">${markup}</svg>`, 'image/svg+xml');
  for (const node of Array.from(parsed.documentElement.childNodes)) svg.append(document.importNode(node, true));
  return h('span', { class: 'ic', 'aria-hidden': label ? null : 'true' }, svg);
}

// ---- Building blocks ------------------------------------------------------------------------------------------------

export interface ButtonOptions {
  variant?: 'primary' | 'secondary' | 'ghost';
  small?: boolean;
  icon?: string | null;
  iconRight?: string | null;
  type?: 'button' | 'submit';
  disabled?: boolean;
  testId?: string;
  ariaLabel?: string;
}

/** A button. variant: primary (default) | secondary | ghost; small; icon / iconRight names. */
export function button(label: string, onClick: ((e: MouseEvent) => void) | null, opts: ButtonOptions = {}): HTMLButtonElement {
  const cls = ['btn', opts.variant && opts.variant !== 'primary' ? opts.variant : '', opts.small ? 'small' : ''].filter(Boolean).join(' ');
  const el: HTMLButtonElement = h('button', {
    type: opts.type ?? 'button', class: cls, disabled: opts.disabled, 'data-testid': opts.testId, 'aria-label': opts.ariaLabel,
    onclick: onClick ? (e: MouseEvent) => { if (!el.disabled) onClick(e); } : null,
  },
  opts.icon ? icon(opts.icon, 18) : null,
  label,
  opts.iconRight ? icon(opts.iconRight, 18) : null);
  return el;
}

/** Disable a button while a task runs ("Please wait…"), then restore it. */
export async function busy<T>(btn: HTMLButtonElement, task: () => Promise<T>, label = 'Please wait…'): Promise<T> {
  const before = Array.from(btn.childNodes);
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  btn.replaceChildren(label);
  try {
    return await task();
  } finally {
    if (btn.isConnected) {
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
      btn.replaceChildren(...before);
    }
  }
}

export const card = (props: Props, ...children: Child[]): HTMLElement =>
  h('section', { ...(props ?? {}), class: `card${props?.class ? ` ${String(props.class)}` : ''}` }, ...children);
export const alertBox = (text: string | null | undefined, tone?: 'error' | null, testId?: string): HTMLElement | null =>
  text ? h('div', { class: `alert${tone === 'error' ? ' error' : ''}`, role: tone === 'error' ? 'alert' : 'status', 'data-testid': testId }, text) : null;
export const badge = (text: string | null | undefined, tone?: string | null, testId?: string): HTMLElement | null =>
  text ? h('span', { class: `badge${tone ? ` ${tone}` : ''}`, 'data-testid': testId }, text) : null;
export const muted = (text: string | null | undefined, props?: Props): HTMLElement | null =>
  text ? h('p', { class: 'muted', ...(props ?? {}) }, text) : null;
/** A notice under a payment or booking (test payments, demo mode). */
export const note = (text: string | null | undefined, testId?: string, extraClass = ''): HTMLElement | null =>
  text ? h('p', { class: `pay-note${extraClass ? ` ${extraClass}` : ''}`, 'data-testid': testId }, h('span', null, icon('info', 16)), h('span', null, text)) : null;

let fieldCount = 0;
export interface FieldOptions {
  kind?: 'text' | 'email' | 'password' | 'textarea' | 'url';
  value?: string;
  maxLength?: number;
  autocomplete?: string;
  placeholder?: string;
  testId?: string;
  onEnter?: () => void;
}

/** A labelled input. Returns { el, input }. */
export function field(label: string, opts: FieldOptions = {}): { el: HTMLElement; input: HTMLInputElement | HTMLTextAreaElement } {
  const id = `f${++fieldCount}`;
  const input = opts.kind === 'textarea'
    ? h('textarea', { id, class: 'input', maxlength: opts.maxLength })
    : h('input', {
      id, class: 'input', type: opts.kind ?? 'text', maxlength: opts.maxLength, autocomplete: opts.autocomplete,
      spellcheck: 'false', placeholder: opts.placeholder,
    });
  if (opts.value) input.value = opts.value;
  if (opts.testId) input.setAttribute('data-testid', opts.testId);
  if (opts.onEnter) {
    input.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter' && opts.kind !== 'textarea') {
        e.preventDefault();
        opts.onEnter?.();
      }
    });
  }
  return { el: h('div', { class: 'field' }, h('label', { for: id }, label), input), input };
}

/** Key / value rows (the booking's details). */
export const keyValue = (rows: [string, string][]): HTMLElement =>
  h('div', { class: 'kv' }, rows.flatMap(([k, v]) => [h('span', { class: 'muted' }, k), h('span', null, v)]));

export const loading = (text = 'Loading…'): HTMLElement =>
  h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), text);

/** A page: the wrap, an optional heading row, then the content. */
export function page(title: string | null, ...children: Child[]): HTMLElement {
  return h('div', { class: 'page' }, h('div', { class: 'wrap' }, title ? h('div', { class: 'page-head' }, h('h1', null, title)) : null, ...children));
}
