// Amounts in minor units (cents) as text for the pages ("$32.00", "€18.00", "¥500", "12.00 CHF"). The browser scripts
// (public/js) format booking amounts with Intl.NumberFormat; this covers what the server renders (the shop's prices).

/** Currencies without minor units (Stripe's zero-decimal currencies). */
const ZERO_DECIMAL = ['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'];

const SYMBOLS: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', INR: '₹', JPY: '¥', AUD: 'A$', CAD: 'CA$', NZD: 'NZ$', SGD: 'S$', HKD: 'HK$', BRL: 'R$', MXN: 'MX$' };

export function formatMoney(amount: number, currency: string): string {
  const c = String(currency || 'USD').toUpperCase();
  const digits = ZERO_DECIMAL.includes(c) ? 0 : 2;
  const n = (Number(amount) / 10 ** digits).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return Object.hasOwn(SYMBOLS, c) ? `${SYMBOLS[c]}${n}` : `${n} ${c}`;
}
