// Fills {noun}, {host}, {time} ... in kit texts. Pure, so pages (server) and components (browser) share it.
export type Vars = Record<string, string | number>;

export function fillWith(text: string | undefined, vars: Vars): string {
  const out = (text ?? '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return out.charAt(0).toUpperCase() + out.slice(1);
}

export function formatTime(isoTime: string, timeZone: string, locale = 'en-GB'): string {
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(isoTime));
}
