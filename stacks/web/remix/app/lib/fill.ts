// Fills {noun}, {host}, {time} ... in kit texts, and writes times and amounts. Pure, so the server (loaders) and the
// browser (components) share it and write the same text (fixed locale, the kit's time zone).
export type Vars = Record<string, string | number>;

export function fillWith(text: string | undefined | null, vars: Vars): string {
  const out = String(text ?? '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return out.charAt(0).toUpperCase() + out.slice(1);
}

export function formatTime(isoTime: string, timeZone: string, locale = 'en-GB'): string {
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(isoTime));
}

/** A clock time ("09:30") in the kit's time zone. */
export function formatClock(isoTime: string, timeZone: string, locale = 'en-GB'): string {
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(isoTime));
}

/** An amount in minor units (cents) as money: 2500 USD → "$25.00", 500 JPY → "¥500". */
export function formatMoney(amount: number, currency: string, locale = 'en-US'): string {
  try {
    const format = new Intl.NumberFormat(locale, { style: 'currency', currency: currency || 'USD' });
    return format.format((Number(amount) || 0) / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
  } catch {
    return `${((Number(amount) || 0) / 100).toFixed(2)} ${currency || ''}`.trim();
  }
}
