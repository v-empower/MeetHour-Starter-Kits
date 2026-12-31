// Amounts in minor units (cents) as text for the pages ("$32.00", "€18.00", "¥500", "12.00 CHF"). The browser scripts
// format booking amounts with Intl.NumberFormat; this covers what the server renders (the shop's prices).

/** Currencies without minor units (Stripe's zero-decimal currencies). */
const ZERO_DECIMAL = ['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'];

/** @type {Record<string, string>} */
const SYMBOLS = { USD: '$', EUR: '€', GBP: '£', INR: '₹', JPY: '¥', AUD: 'A$', CAD: 'CA$', NZD: 'NZ$', SGD: 'S$', HKD: 'HK$', BRL: 'R$', MXN: 'MX$' };

function formatMoney(/** @type {number} */ amount, /** @type {string} */ currency) {
  const c = String(currency || 'USD').toUpperCase();
  const digits = ZERO_DECIMAL.includes(c) ? 0 : 2;
  const n = (Number(amount) / 10 ** digits).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return Object.hasOwn(SYMBOLS, c) ? `${SYMBOLS[c]}${n}` : `${n} ${c}`;
}

module.exports = { formatMoney };
