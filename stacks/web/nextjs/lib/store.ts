// A small JSON file store (data/kit-store.json) so the kit runs with no database. Swap it for your own database:
// every read and write goes through load() / save() here.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { setting } from './kit';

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
  paymentStatus?: 'none' | 'unpaid' | 'paid';
  amount?: number;
  currency?: string;
  paidAt?: string | null;
  createdAt: string;
  updatedAt: string;
  tokenHash: string;
  // Not sent to browsers:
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

export interface Db { sessions: Session[]; bookings: Booking[]; events: WebhookEvent[]; orders?: Order[]; seeded: string | null; settings?: { conference?: unknown } }

export function storePath(): string {
  return setting('KIT_STORE_PATH') || join(process.cwd(), 'data', 'kit-store.json');
}

export function load(): Db {
  const path = storePath();
  if (!existsSync(/*turbopackIgnore: true*/ path)) return { sessions: [], bookings: [], events: [], seeded: null };
  return JSON.parse(readFileSync(/*turbopackIgnore: true*/ path, 'utf8')) as Db;
}

export function save(db: Db): void {
  const path = storePath();
  mkdirSync(/*turbopackIgnore: true*/ dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(/*turbopackIgnore: true*/ tmp, JSON.stringify(db, null, 2));
  renameSync(/*turbopackIgnore: true*/ tmp, path);
}

/** Run a change against the store and save it. */
export function update<T>(fn: (db: Db) => T): T {
  const db = load();
  const out = fn(db);
  save(db);
  return out;
}

export function id(prefix: string): string {
  return `${prefix}_${randomBytes(6).toString('base64url')}`;
}
