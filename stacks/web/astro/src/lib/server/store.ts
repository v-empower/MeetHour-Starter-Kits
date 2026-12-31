// A small JSON file store (data/kit-store.json, or KIT_STORE_PATH) so the kit runs with no database. Swap it for your
// own database: every read and write goes through load() / update() here. Node runs one request's synchronous code at a
// time, so a load-change-save in update() is never interleaved; run one server process per store file.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { appRoot, setting } from './settings';

export type SessionKind = 'slot' | 'group' | 'webinar' | 'queue';

export interface Session {
  id: string;
  title: string;
  kind: SessionKind;
  startsAt: string;
  durationMin: number;
  capacity: number;
  status: 'scheduled' | 'live' | 'ended';
  createdAt: string;
  // Not sent to browsers:
  meetingId?: string;
  passcode?: string;
  demoExpiresAt?: string;
}

export interface Booking {
  id: string;
  sessionId: string;
  name: string;
  email: string;
  notes: string;
  status: 'booked' | 'waiting' | 'admitted' | 'joined' | 'left' | 'cancelled';
  paymentStatus: 'none' | 'unpaid' | 'paid';
  amount?: number;
  currency?: string;
  paidAt?: string | null;
  createdAt: string;
  updatedAt: string;
  // Not sent to browsers:
  tokenHash: string;
  checkoutId?: string;
}

/** One purchase of a product (live shopping) or one gift (fundraising). */
export interface Order {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  amount: number;
  currency: string;
  buyerName: string;
  buyerEmail: string;
  status: 'unpaid' | 'paid';
  createdAt: string;
  paidAt: string | null;
  // Not sent to browsers:
  tokenHash: string;
  checkoutId?: string;
}

export interface WebhookEvent {
  id: string;
  type: string;
  meetingId: string;
  receivedAt: string;
  verified: boolean;
  data: unknown;
}

export interface Db {
  sessions: Session[];
  bookings: Booking[];
  orders: Order[];
  events: WebhookEvent[];
  seeded: string | null;
  settings: { conference?: unknown };
}

export function storePath(): string {
  return setting('KIT_STORE_PATH') || join(appRoot(), 'data', 'kit-store.json');
}

export function load(): Db {
  const path = storePath();
  const db: Partial<Db> = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  return { sessions: db.sessions ?? [], bookings: db.bookings ?? [], orders: db.orders ?? [], events: db.events ?? [], seeded: db.seeded ?? null, settings: db.settings ?? {} };
}

function save(db: Db): void {
  const path = storePath();
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(db, null, 2));
  renameSync(tmp, path);
}

/** Run a change against the store and save it (nothing is saved when the change throws). */
export function update<T>(fn: (db: Db) => T): T {
  const db = load();
  const out = fn(db);
  save(db);
  return out;
}

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(6).toString('base64url')}`;
}
