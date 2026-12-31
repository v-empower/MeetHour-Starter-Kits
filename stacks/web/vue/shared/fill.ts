// Fills {noun}, {host}, {time} ... in kit texts, and formats times and money. Pure, so the server and the Vue pages (browser) share it.
export type Vars = Record<string, string | number>;

export function fillWith(text: string | undefined, vars: Vars): string {
  const out = (text ?? '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return out.charAt(0).toUpperCase() + out.slice(1);
}

export function formatTime(isoTime: string, timeZone: string, locale = 'en-GB'): string {
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(isoTime));
}

/** An amount in minor units (cents) as money: 2500 USD → "$25.00". */
export function formatMoney(amount: number, currency: string, locale = 'en-US'): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: currency || 'USD' }).format((amount || 0) / 100);
  } catch {
    return `${((amount || 0) / 100).toFixed(2)} ${currency}`;
  }
}
