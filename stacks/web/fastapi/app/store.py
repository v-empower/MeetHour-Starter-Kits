"""
The kit's data: SQLite through Python's own sqlite3 module (no database server, no ORM). One file, data/kit.sqlite
(KIT_DB_PATH moves it; /app/data is a volume in Docker). The tables are made at the first connection.

Rows come back as dicts. Each thread has its own connection (FastAPI runs the kit's routes in a thread pool). Writes
that check something first (a free slot, seats left) run in write(), one BEGIN IMMEDIATE transaction, so two requests
cannot both take the last place.
"""
import json
import os
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path

from .kitconfig import ROOT

SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,                 -- slot | group | webinar | queue
    starts_at TEXT NOT NULL,            -- ISO-8601 UTC
    duration_min INTEGER NOT NULL,
    capacity INTEGER NOT NULL,
    status TEXT NOT NULL,               -- scheduled | live | ended
    created_at TEXT NOT NULL,
    meeting_id TEXT,                    -- the Meet Hour meeting (never sent to browsers)
    passcode TEXT,
    demo_expires_at TEXT
);
CREATE INDEX IF NOT EXISTS sessions_starts_at ON sessions (starts_at);
CREATE INDEX IF NOT EXISTS sessions_meeting_id ON sessions (meeting_id);

CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,               -- booked | waiting | admitted | joined | left | cancelled
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    token_hash TEXT NOT NULL,           -- SHA-256 of the guest's private token (the token itself is never kept)
    payment_status TEXT NOT NULL DEFAULT 'none',   -- none | unpaid | paid
    amount INTEGER,                     -- minor units (cents)
    currency TEXT,
    checkout_id TEXT,                   -- Stripe Checkout Session (never sent to browsers or apps)
    paid_at TEXT
);
CREATE INDEX IF NOT EXISTS bookings_session ON bookings (session_id);
CREATE INDEX IF NOT EXISTS bookings_status ON bookings (status);

CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    product_name TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    amount INTEGER NOT NULL,            -- minor units (cents)
    currency TEXT NOT NULL,
    buyer_name TEXT NOT NULL,
    buyer_email TEXT NOT NULL,
    status TEXT NOT NULL,               -- unpaid | paid
    created_at TEXT NOT NULL,
    paid_at TEXT,
    token_hash TEXT NOT NULL,           -- SHA-256 of the buyer's order token
    checkout_id TEXT
);
CREATE INDEX IF NOT EXISTS orders_created ON orders (created_at);

CREATE TABLE IF NOT EXISTS webhook_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id TEXT NOT NULL,
    type TEXT NOT NULL,
    meeting_id TEXT NOT NULL DEFAULT '',
    received_at TEXT NOT NULL,
    verified INTEGER NOT NULL,
    data TEXT                           -- JSON
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT                          -- JSON
);
"""

_local = threading.local()


def db_path() -> Path:
    own = os.environ.get('KIT_DB_PATH', '').strip()
    return Path(own) if own else ROOT / 'data' / 'kit.sqlite'


def connection() -> sqlite3.Connection:
    """This thread's connection to the kit's database (made, with the tables, at first use)."""
    path = str(db_path())
    conn = getattr(_local, 'conn', None)
    if conn is not None and _local.path == path:
        return conn
    if conn is not None:
        conn.close()
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=15, isolation_level=None)  # autocommit; write() opens transactions itself
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode=WAL')  # the page polls read while a booking writes
    conn.execute('PRAGMA busy_timeout=15000')
    conn.execute('PRAGMA foreign_keys=ON')
    conn.executescript(SCHEMA)
    _local.conn, _local.path = conn, path
    return conn


def close() -> None:
    """Close this thread's connection (tests, before the database file goes away)."""
    conn = getattr(_local, 'conn', None)
    if conn is not None:
        conn.close()
        _local.conn = _local.path = None


@contextmanager
def write():
    """One write transaction (BEGIN IMMEDIATE takes SQLite's write lock first, so checks see every booking)."""
    conn = connection()
    if conn.in_transaction:
        yield conn
        return
    conn.execute('BEGIN IMMEDIATE')
    try:
        yield conn
    except BaseException:
        conn.execute('ROLLBACK')
        raise
    conn.execute('COMMIT')


def one(sql: str, *args) -> dict | None:
    row = connection().execute(sql, args).fetchone()
    return dict(row) if row is not None else None


def rows(sql: str, *args) -> list[dict]:
    return [dict(r) for r in connection().execute(sql, args).fetchall()]


def run(sql: str, *args) -> int:
    """Run a change; the number of rows it touched."""
    return connection().execute(sql, args).rowcount


def insert(table: str, values: dict) -> None:
    cols = ', '.join(values)
    marks = ', '.join('?' for _ in values)
    connection().execute(f'INSERT INTO {table} ({cols}) VALUES ({marks})', tuple(values.values()))


def update(table: str, key: str, values: dict) -> None:
    sets = ', '.join(f'{c} = ?' for c in values)
    connection().execute(f'UPDATE {table} SET {sets} WHERE id = ?', (*values.values(), key))


# ---- Settings (key → JSON value): seeding stamp, the host's Meeting settings ------------------------------------

def setting(key: str):
    row = one('SELECT value FROM settings WHERE key = ?', key)
    return None if row is None or row['value'] is None else json.loads(row['value'])


def set_setting(key: str, value) -> None:
    run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        key, json.dumps(value, ensure_ascii=False))


def forget_setting(key: str) -> None:
    run('DELETE FROM settings WHERE key = ?', key)
