// A small JSON file store (data/kit-store.json, KIT_STORE_PATH moves it) so the kit runs with no database. Every read
// and write goes through load() / update() here: swap this class for your own database.
// Node runs one request's synchronous code at a time, so a load-change-save inside update() is never interleaved.
import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { appRoot, setting } from './settings';
import type { Db } from './types';

const empty = (): Db => ({ sessions: [], bookings: [], orders: [], events: [], seeded: null, settings: {} });

@Injectable()
export class StoreService {
  path(): string {
    return setting('KIT_STORE_PATH') || join(appRoot(), 'data', 'kit-store.json');
  }

  load(): Db {
    const path = this.path();
    if (!existsSync(path)) return empty();
    return { ...empty(), ...(JSON.parse(readFileSync(path, 'utf8')) as Partial<Db>) };
  }

  save(db: Db): void {
    const path = this.path();
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(db, null, 2));
    renameSync(tmp, path);
  }

  /** Run a change against the store and save it (nothing is saved when fn throws). */
  update<T>(fn: (db: Db) => T): T {
    const db = this.load();
    const out = fn(db);
    this.save(db);
    return out;
  }
}

/** A new record id: s_…, b_…, o_…, e_… */
export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(6).toString('base64url')}`;
}
