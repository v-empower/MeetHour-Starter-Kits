// Fills {noun}, {host}, {time} ... in kit texts and starts them with a capital letter (public/js/kit.js fill() does the
// same in the browser).

/** @typedef {Record<string, string | number>} Vars */

/**
 * @param {string | null | undefined} text
 * @param {Vars} vars
 * @returns {string}
 */
export function fillWith(text, vars) {
  const out = String(text ?? '').replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));
  return out.charAt(0).toUpperCase() + out.slice(1);
}
