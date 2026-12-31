// Fills {noun}, {host}, {time} ... in kit texts, the same way as the web kit (web/lib/fill.ts), and formats times.
// Shared by the main process, the window and the tests (plain ES module, no Node or DOM APIs).

/** @typedef {Record<string, string | number>} Vars */

/** @param {string | undefined | null} text @param {Vars} vars */
export function fillWith(text, vars) {
  const out = String(text ?? '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** "Wed 30 Dec, 10:00" in the kit's time zone. */
export function formatTime(isoTime, timeZone, locale = 'en-GB') {
  const date = new Date(isoTime);
  if (Number.isNaN(date.getTime())) return '';
  const options = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' };
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(date);
  } catch {
    // An unknown time zone name: show the computer's local time rather than nothing.
    return new Intl.DateTimeFormat(locale, options).format(date);
  }
}

/** "10:30" in the kit's time zone. */
export function formatClock(isoTime, timeZone, locale) {
  const date = new Date(isoTime);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
  }
}

/** The next `count` weekdays (Monday to Friday) from `from`, as local dates. */
export function nextWeekdays(count, from = new Date()) {
  const out = [];
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  while (out.length < count) {
    if (d.getDay() !== 0 && d.getDay() !== 6) out.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/** The next `count` days from `from` (any weekday), as local dates. */
export function nextDays(count, from = new Date()) {
  return Array.from({ length: count }, (_, i) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + i));
}

/** 2026-12-30 for a local date. */
export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
