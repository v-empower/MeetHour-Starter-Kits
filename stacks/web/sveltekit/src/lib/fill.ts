// Fills {noun}, {host}, {time} ... in kit texts, and writes amounts as money. Pure, so server code and components share it.
export type Vars = Record<string, string | number>;

export function fillWith(text: string | undefined | null, vars: Vars): string {
  const out = (text ?? '').replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** Currencies without minor units (Stripe's zero-decimal currencies). */
const ZERO_DECIMAL = ['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'];

/** An amount in minor units (cents) as money: 2500 USD → "$25.00", 500 JPY → "¥500". */
export function formatMoney(amount: number, currency: string, locale = 'en-US'): string {
  const c = String(currency || 'USD').toUpperCase();
  const digits = ZERO_DECIMAL.includes(c) ? 0 : 2;
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: c, minimumFractionDigits: digits, maximumFractionDigits: digits })
      .format((Number(amount) || 0) / 10 ** digits);
  } catch {
    return `${((Number(amount) || 0) / 10 ** digits).toFixed(digits)} ${c}`;
  }
}
