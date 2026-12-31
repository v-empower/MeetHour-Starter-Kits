// Texts and amounts for the pages the server renders.
export type Vars = Record<string, string | number>;

/** Fill {noun}, {host}, {time} ... in a kit text and start it with a capital letter. */
export function fillWith(text: string | undefined, vars: Vars): string {
  const out = String(text ?? '').replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** Currencies without minor units (Stripe's zero-decimal currencies). */
const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
const SYMBOLS: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', INR: '₹', JPY: '¥', AUD: 'A$', CAD: 'CA$', NZD: 'NZ$', SGD: 'S$', HKD: 'HK$', BRL: 'R$', MXN: 'MX$' };

/** An amount in minor units (cents) as text: 3200 USD → "$32.00", 500 JPY → "¥500", 1200 CHF → "12.00 CHF". */
export function formatMoney(amount: number, currency: string): string {
  const c = String(currency || 'USD').toUpperCase();
  const zero = ZERO_DECIMAL.has(c);
  const n = (zero ? amount : amount / 100).toLocaleString('en-US', { minimumFractionDigits: zero ? 0 : 2, maximumFractionDigits: zero ? 0 : 2 });
  return SYMBOLS[c] ? `${SYMBOLS[c]}${n}` : `${n} ${c}`;
}
