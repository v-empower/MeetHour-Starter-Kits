// Texts and amounts: {noun}, {host}, {time} ... in the catalog's texts, times and money as the pages show them.
export type Vars = Record<string, string | number>;

/** Fill {noun}, {host} ... in a text and start it with a capital letter (the same as public/js/kit.js). */
export function fillWith(text: string | undefined | null, vars: Vars): string {
  const out = String(text ?? '').replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
  return out.charAt(0).toUpperCase() + out.slice(1);
}

export function formatTime(isoTime: string, timeZone: string, locale = 'en-GB'): string {
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(isoTime));
}

/** An amount in minor units (cents) as money: 2500 USD → "$25.00", 500 JPY → "¥500". */
export function formatMoney(amount: number, currency: string, locale = 'en-US'): string {
  try {
    const format = new Intl.NumberFormat(locale, { style: 'currency', currency: currency || 'USD' });
    return format.format((Number(amount) || 0) / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
  } catch {
    return `${((Number(amount) || 0) / 100).toFixed(2)} ${currency}`.trim();
  }
}
