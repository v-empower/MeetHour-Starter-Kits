// The views are plain JavaScript functions that return HTML built with the html`...` tag below: every value put into
// the template is escaped (text and attribute values, the way React escapes: &#x27; and &quot;), except values that
// are HTML already (another html`...` result, or raw() for trusted markup such as the feather icons). Arrays are joined,
// and null, undefined, true and false render nothing, so `${cond && html`...`}` and `${list.map(...)}` just work.

const ESCAPES = /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' });

/** Markup that is safe to put into a page as it is. */
export class Html {
  constructor(/** @type {string} */ value) {
    this.value = value;
  }

  toString() {
    return this.value;
  }
}

/** @typedef {Html | string | number | boolean | null | undefined | Value[]} Value */

export function escapeHtml(/** @type {unknown} */ s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** Trusted markup (never user input). */
export function raw(/** @type {unknown} */ markup) {
  return new Html(String(markup ?? ''));
}

function piece(/** @type {Value} */ v) {
  if (v == null || typeof v === 'boolean') return '';
  if (v instanceof Html) return v.value;
  if (Array.isArray(v)) return v.map(piece).join('');
  return escapeHtml(v);
}

/** html`<p>${text}</p>`: an Html value with every interpolated value escaped. */
export function html(/** @type {TemplateStringsArray} */ strings, /** @type {Value[]} */ ...values) {
  let out = strings[0];
  values.forEach((v, i) => { out += piece(v) + strings[i + 1]; });
  return new Html(out);
}

/**
 * Attributes from an object: attrs({ class: 'btn', disabled: !ok, 'hx-vals': { id } }) → ` class="btn" hx-vals="{...}"`.
 * true writes the bare name, false / null / undefined leave it out, objects are written as JSON (hx-vals, hx-headers).
 */
export function attrs(/** @type {Record<string, unknown>} */ map) {
  let out = '';
  for (const [name, value] of Object.entries(map)) {
    if (value == null || value === false) continue;
    if (value === true) out += ` ${name}`;
    else out += ` ${name}="${escapeHtml(typeof value === 'object' ? JSON.stringify(value) : value)}"`;
  }
  return new Html(out);
}
