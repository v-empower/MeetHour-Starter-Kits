// Small DOM helpers for the screens: h() builds elements (like the web kit's js/kit.js), icon() draws a Feather icon,
// and the building blocks every screen uses (cards, buttons, fields, badges, alerts), with the web kit's classes so
// kit.css styles them.
import icons from './feather.json' with { type: 'json' };

/**
 * h('button', { class: 'btn', onclick }, 'Text', child, [more]): build an element. Props: class, style (object),
 * on<event> functions, aria-* and data-* attributes, booleans (disabled, hidden ...), anything else as an attribute.
 * @returns {HTMLElement}
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = String(value);
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'value' && 'value' in el) el.value = String(value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children) {
    if (child == null || child === false || child === '') continue;
    if (Array.isArray(child)) append(el, child);
    else el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/** Replace an element's content. */
export function mount(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

/** A Feather icon (stroke follows the text colour). Unknown names draw nothing. */
export function icon(name, size = 22, label) {
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  for (const [k, v] of Object.entries({
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: `feather feather-${name}`,
  })) svg.setAttribute(k, String(v));
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else svg.setAttribute('aria-hidden', 'true');
  // The markup comes from feather.json, a file of this app (Feather icons 4.29.2, MIT licence), never from a server.
  const markup = Object.hasOwn(icons, name) ? icons[name] : '';
  const parsed = new DOMParser().parseFromString(`<svg xmlns="${svgNs}">${markup}</svg>`, 'image/svg+xml');
  for (const node of [...parsed.documentElement.childNodes]) svg.append(document.importNode(node, true));
  return h('span', { class: 'ic', 'aria-hidden': label ? null : 'true' }, svg);
}

// ---- Building blocks ------------------------------------------------------------------------------------------------

/** A button. variant: primary (default) | secondary | ghost; small; icon / iconRight names; busy shows "Please wait…". */
export function button(label, onClick, opts = {}) {
  const cls = ['btn', opts.variant && opts.variant !== 'primary' ? opts.variant : '', opts.small ? 'small' : ''].filter(Boolean).join(' ');
  const el = h('button', {
    type: opts.type ?? 'button', class: cls, disabled: opts.disabled || opts.busy, 'data-testid': opts.testId,
    'aria-label': opts.ariaLabel, 'aria-busy': opts.busy ? 'true' : null,
    onclick: onClick ? (e) => { if (!el.disabled) onClick(e); } : null,
  },
  opts.icon ? icon(opts.icon, 18) : null,
  opts.busy ? (opts.busyLabel ?? 'Please wait…') : label,
  opts.iconRight ? icon(opts.iconRight, 18) : null);
  return el;
}

/** Disable a button while a task runs, then restore it. */
export async function busy(btn, task, label = 'Please wait…') {
  const before = [...btn.childNodes];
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

export const card = (props, ...children) => h('section', { ...(props ?? {}), class: `card${props?.class ? ` ${props.class}` : ''}` }, ...children);
export const alertBox = (text, tone, testId) => (text ? h('div', { class: `alert${tone === 'error' ? ' error' : ''}`, role: tone === 'error' ? 'alert' : 'status', 'data-testid': testId }, text) : null);
export const badge = (text, tone, testId) => (text ? h('span', { class: `badge${tone ? ` ${tone}` : ''}`, 'data-testid': testId }, text) : null);
export const muted = (text, props) => (text ? h('p', { class: 'muted', ...(props ?? {}) }, text) : null);

let fieldCount = 0;
/** A labelled input. kind: text | email | password | textarea | number. Returns { el, input }. */
export function field(label, opts = {}) {
  const id = `f${++fieldCount}`;
  const input = opts.kind === 'textarea'
    ? h('textarea', { id, class: 'input', maxlength: opts.maxLength, name: opts.name })
    : h('input', {
      id, class: 'input', type: opts.kind ?? 'text', maxlength: opts.maxLength, autocomplete: opts.autocomplete, name: opts.name,
      inputmode: opts.inputmode, spellcheck: 'false', placeholder: opts.placeholder,
    });
  if (opts.value) input.value = opts.value;
  if (opts.testId) input.setAttribute('data-testid', opts.testId);
  if (opts.onEnter) input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && opts.kind !== 'textarea') { e.preventDefault(); opts.onEnter(); } });
  return { el: h('div', { class: 'field' }, h('label', { for: id }, label), input), input };
}

/** Key / value rows (the booking's details). */
export const keyValue = (rows) => h('div', { class: 'kv' }, rows.flatMap(([k, v]) => [h('span', { class: 'muted' }, k), h('span', null, v)]));

export const loading = (text = 'Loading…') => h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), text);

/** A page: the wrap, an optional heading row, then the content. */
export function page(title, ...children) {
  return h('div', { class: 'page' }, h('div', { class: 'wrap' }, title ? h('div', { class: 'page-head' }, h('h1', null, title)) : null, ...children));
}
