// A small htmx stand-in for the tests: parse a page with jsdom, find the elements with hx- attributes, and build the
// request htmx would send for one (method, URL, hx-headers of the element and its parents, the enclosing form's fields
// for non-GET requests, hx-include and hx-vals). The tests send it to the app with HX-Request: true and look at the
// answer, so every hx- attribute is checked against a real route that does what the page needs.
import { JSDOM } from 'jsdom';

const VERBS = ['get', 'post', 'put', 'patch', 'delete'];

/** @param {string} markup */
export function parse(markup) {
  return new JSDOM(markup).window.document;
}

/** Every element with an hx-get / hx-post / ... attribute. @param {Document | Element} root */
export function hxElements(root) {
  return Array.from(root.querySelectorAll(VERBS.map((v) => `[hx-${v}]`).join(',')));
}

/** The method and URL an element asks for. @param {Element} el */
export function hxTarget(el) {
  const verb = /** @type {string} */ (VERBS.find((v) => el.hasAttribute(`hx-${v}`)));
  return { method: verb.toUpperCase(), url: /** @type {string} */ (el.getAttribute(`hx-${verb}`)) };
}

/** Add the named, enabled fields under root (or root itself) the way a browser submits them. */
function addFields(/** @type {URLSearchParams} */ out, /** @type {Element} */ root) {
  const fields = root.matches('input,select,textarea') ? [root] : Array.from(root.querySelectorAll('input,select,textarea'));
  for (const f of /** @type {HTMLInputElement[]} */ (fields)) {
    if (!f.name || f.disabled || f.closest('fieldset[disabled]')) continue;
    if ((f.type === 'checkbox' || f.type === 'radio') && !f.checked) continue;
    out.append(f.name, f.value);
  }
}

/**
 * The request htmx would send for this element.
 * @param {Element} el
 * @returns {{ method: string, url: string, headers: Record<string, string>, form: URLSearchParams }}
 */
export function hxRequest(el) {
  const { method, url } = hxTarget(el);
  /** @type {Record<string, string>} */
  const headers = {};
  /** @type {Record<string, unknown>} */
  const vals = {};
  for (let e = /** @type {Element | null} */ (el); e; e = e.parentElement) {
    const h = e.getAttribute('hx-headers');
    if (h) for (const [k, v] of Object.entries(JSON.parse(h))) if (!(k in headers)) headers[k] = String(v);
    const v = e.getAttribute('hx-vals');
    if (v) for (const [k, x] of Object.entries(JSON.parse(v))) if (!(k in vals)) vals[k] = x;
  }
  const form = new URLSearchParams();
  if (method !== 'GET') {
    const owner = el.closest('form');
    if (owner) addFields(form, owner);
  }
  for (const part of (el.getAttribute('hx-include') ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const found = part.startsWith('closest ') ? el.closest(part.slice(8)) : el.ownerDocument.querySelector(part);
    if (!found) throw new Error(`hx-include ${part} finds nothing`);
    addFields(form, found);
  }
  for (const [k, v] of Object.entries(vals)) form.set(k, String(v));
  return { method, url, headers, form };
}

/** /visit/:id/waiting → a regular expression for the path. @param {string} path */
const pattern = (path) => new RegExp(`^${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\?:[A-Za-z_]+/g, '[^/]+')}$`);

/**
 * Is there a route (not a catch-all) for this method and URL?
 * @param {{ method: string, path: string }[]} routes the app's routes (Hono app.routes)
 * @param {string} method @param {string} url
 */
export function routeExists(routes, method, url) {
  const path = new URL(url, 'http://kit.test').pathname;
  return routes.some((r) => r.method === method && !r.path.includes('*') && pattern(r.path).test(path));
}

/** The element that gives el its hx- attribute: el itself, or the closest parent that has it and lets it be inherited. */
function owner(/** @type {Element} */ el, /** @type {string} */ name) {
  const found = el.closest(`[${name}]`);
  if (!found || found === el) return found;
  const blocked = found.getAttribute('hx-disinherit');
  return blocked && (blocked === '*' || blocked.split(/\s+/).includes(name)) ? null : found;
}

/**
 * Put an answer into the page the way htmx does: out-of-band pieces (hx-swap-oob) replace the elements with their id,
 * the rest goes into the element's hx-target (or HX-Retarget) with its hx-swap (innerHTML or outerHTML).
 * @param {Element} el the element that asked
 * @param {{ text: string, headers: { get: (name: string) => string | null } }} answer
 */
export function swap(el, answer) {
  const doc = el.ownerDocument;
  const fragment = doc.createElement('template');
  fragment.innerHTML = answer.text;
  for (const oob of Array.from(fragment.content.querySelectorAll('[hx-swap-oob]'))) {
    const old = doc.getElementById(oob.id);
    if (!old) throw new Error(`out-of-band #${oob.id} is not on the page`);
    oob.removeAttribute('hx-swap-oob');
    old.replaceWith(oob);
  }
  const targetOwner = owner(el, 'hx-target');
  const spec = answer.headers.get('hx-retarget') ?? targetOwner?.getAttribute('hx-target') ?? null;
  const target = !spec ? el : spec === 'this' ? /** @type {Element} */ (targetOwner) : doc.querySelector(spec);
  if (!target) throw new Error(`hx-target ${spec} is not on the page`);
  const style = answer.headers.get('hx-reswap') ?? owner(el, 'hx-swap')?.getAttribute('hx-swap') ?? 'innerHTML';
  if (style === 'outerHTML') target.replaceWith(fragment.content);
  else target.replaceChildren(fragment.content);
}
