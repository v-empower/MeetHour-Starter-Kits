// A small JSON file store (data/kit-store.json, or KIT_STORE_PATH) so the kit runs with no database. Swap it for your
// own database (Waterline models with sails-disk, sails-mysql or sails-postgresql, or any client): every read and
// write goes through load() / save() here.
const { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { randomBytes } = require('node:crypto');
const { root } = require('./kit');

/**
 * @typedef {'slot' | 'group' | 'webinar' | 'queue'} SessionKind
 * @typedef {{ id: string, title: string, kind: SessionKind, startsAt: string, durationMin: number, capacity: number,
 *   status: 'scheduled' | 'live' | 'ended', createdAt: string, meetingId?: string, passcode?: string,
 *   demoExpiresAt?: string }} Session  meetingId, passcode and demoExpiresAt are never sent to browsers.
 * @typedef {{ id: string, sessionId: string, name: string, email: string, notes: string,
 *   status: 'booked' | 'waiting' | 'admitted' | 'joined' | 'left' | 'cancelled', paymentStatus?: 'none' | 'unpaid' | 'paid',
 *   amount?: number, currency?: string | null, paidAt?: string, createdAt: string, updatedAt: string, tokenHash: string,
 *   checkoutId?: string }} Booking  tokenHash and checkoutId (the Stripe Checkout Session) are never sent to clients.
 * @typedef {{ id: string, productId: string, productName: string, quantity: number, amount: number, currency: string,
 *   buyerName: string, buyerEmail: string, status: 'unpaid' | 'paid', createdAt: string, paidAt: string | null,
 *   tokenHash: string, checkoutId?: string }} Order
 * @typedef {{ id: string, type: string, meetingId: string, receivedAt: string, verified: boolean, data: unknown }} WebhookEvent
 * @typedef {{ sessions: Session[], bookings: Booking[], orders: Order[], events: WebhookEvent[], seeded: string | null,
 *   settings?: { conference?: unknown } }} Db
 */

function storePath() {
  return process.env.KIT_STORE_PATH || join(root, 'data', 'kit-store.json');
}

/** @returns {Db} */
function load() {
  const path = storePath();
  if (!existsSync(path)) return { sessions: [], bookings: [], orders: [], events: [], seeded: null };
  const db = JSON.parse(readFileSync(path, 'utf8'));
  db.orders ??= [];
  return db;
}

/** @param {Db} db */
function save(db) {
  const path = storePath();
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(db, null, 2));
  renameSync(tmp, path);
}

/**
 * Run a change against the store and save it.
 * @template T
 * @param {(db: Db) => T} fn
 * @returns {T}
 */
function update(fn) {
  const db = load();
  const out = fn(db);
  save(db);
  return out;
}

function id(/** @type {string} */ prefix) {
  return `${prefix}_${randomBytes(6).toString('base64url')}`;
}

module.exports = { storePath, load, save, update, id };
