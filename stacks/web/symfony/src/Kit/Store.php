<?php

declare(strict_types=1);

namespace App\Kit;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\DriverManager;
use PDO;
use Throwable;

/**
 * The kit's data: one SQLite file (data/kit.sqlite, or KIT_DB_PATH) through Doctrine DBAL. The tables are created on
 * first use: sessions, bookings, orders, webhook_events and settings (key/value JSON: "seeded", the host's Meeting
 * settings, the Meet Hour access token). Swap the DBAL connection for MySQL or PostgreSQL when the kit grows.
 */
final class Store
{
    private ?Connection $db = null;

    private int $depth = 0;

    private const SCHEMA = [
        <<<'SQL'
        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            kind TEXT NOT NULL,                      -- slot | group | webinar | queue
            starts_at TEXT NOT NULL,                 -- ISO-8601 UTC
            duration_min INTEGER NOT NULL,
            capacity INTEGER NOT NULL,
            status TEXT NOT NULL DEFAULT 'scheduled', -- scheduled | live | ended
            created_at TEXT NOT NULL,
            meeting_id TEXT,                         -- the Meet Hour meeting (never sent to browsers)
            passcode TEXT,
            demo_expires_at TEXT
        )
        SQL,
        'CREATE INDEX IF NOT EXISTS sessions_starts_at ON sessions (starts_at)',
        'CREATE INDEX IF NOT EXISTS sessions_meeting_id ON sessions (meeting_id)',
        <<<'SQL'
        CREATE TABLE IF NOT EXISTS bookings (
            id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            email TEXT NOT NULL DEFAULT '',
            notes TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'booked',   -- booked | waiting | admitted | joined | left | cancelled
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            token_hash TEXT NOT NULL,                -- SHA-256 of the guest's private link token
            payment_status TEXT NOT NULL DEFAULT 'none', -- none | unpaid | paid
            amount INTEGER,                          -- minor units (cents)
            currency TEXT,
            checkout_id TEXT,                        -- Stripe Checkout Session (never sent out)
            paid_at TEXT
        )
        SQL,
        'CREATE INDEX IF NOT EXISTS bookings_session ON bookings (session_id)',
        'CREATE INDEX IF NOT EXISTS bookings_status ON bookings (status)',
        <<<'SQL'
        CREATE TABLE IF NOT EXISTS orders (
            id TEXT PRIMARY KEY,
            product_id TEXT NOT NULL,
            product_name TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            amount INTEGER NOT NULL,
            currency TEXT NOT NULL,
            buyer_name TEXT NOT NULL,
            buyer_email TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'unpaid',   -- unpaid | paid
            created_at TEXT NOT NULL,
            paid_at TEXT,
            token_hash TEXT NOT NULL,
            checkout_id TEXT
        )
        SQL,
        'CREATE INDEX IF NOT EXISTS orders_created ON orders (created_at)',
        <<<'SQL'
        CREATE TABLE IF NOT EXISTS webhook_events (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            event_id TEXT NOT NULL,
            type TEXT NOT NULL,
            meeting_id TEXT NOT NULL DEFAULT '',
            received_at TEXT NOT NULL,
            verified INTEGER NOT NULL DEFAULT 1,
            data TEXT
        )
        SQL,
        'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)',
    ];

    public function __construct(private readonly Kit $kit) {}

    public function connection(): Connection
    {
        if ($this->db !== null) {
            return $this->db;
        }
        $path = $this->kit->env('KIT_DB_PATH') ?: $this->kit->base().'/data/kit.sqlite';
        if (! is_dir(dirname($path))) {
            mkdir(dirname($path), 0775, true);
        }
        $db = DriverManager::getConnection([
            'driver' => 'pdo_sqlite',
            'path' => $path,
            'driverOptions' => [PDO::ATTR_TIMEOUT => 10], // wait up to 10 s for another request's write
        ]);
        $db->executeStatement('PRAGMA journal_mode = WAL'); // readers do not wait for the writer
        $db->executeStatement('PRAGMA foreign_keys = ON');
        foreach (self::SCHEMA as $sql) {
            $db->executeStatement($sql);
        }

        return $this->db = $db;
    }

    /** @return list<array<string, mixed>> */
    public function all(string $sql, array $params = []): array
    {
        return $this->connection()->fetchAllAssociative($sql, $params);
    }

    /** @return array<string, mixed>|null */
    public function one(string $sql, array $params = []): ?array
    {
        $row = $this->connection()->fetchAssociative($sql, $params);

        return $row === false ? null : $row;
    }

    public function value(string $sql, array $params = []): mixed
    {
        $v = $this->connection()->fetchOne($sql, $params);

        return $v === false ? null : $v;
    }

    /** Run a change; the number of rows it changed. */
    public function run(string $sql, array $params = []): int
    {
        return (int) $this->connection()->executeStatement($sql, $params);
    }

    public function insert(string $table, array $row): void
    {
        $cols = array_keys($row);
        $this->run('INSERT INTO '.$table.' ('.implode(', ', $cols).') VALUES ('.implode(', ', array_fill(0, count($cols), '?')).')', array_values($row));
    }

    public function update(string $table, string $id, array $row): int
    {
        $set = implode(', ', array_map(fn ($c) => "$c = ?", array_keys($row)));

        return $this->run("UPDATE $table SET $set WHERE id = ?", [...array_values($row), $id]);
    }

    /**
     * Run a change as one write transaction. BEGIN IMMEDIATE takes SQLite's write lock first, so checks (a free slot,
     * seats left) see every booking. Nested calls join the outer transaction.
     */
    public function transaction(callable $fn): mixed
    {
        if ($this->depth > 0) {
            return $fn();
        }
        $db = $this->connection();
        $db->executeStatement('BEGIN IMMEDIATE');
        $this->depth++;
        try {
            $result = $fn();
            $db->executeStatement('COMMIT');

            return $result;
        } catch (Throwable $e) {
            $db->executeStatement('ROLLBACK');
            throw $e;
        } finally {
            $this->depth--;
        }
    }

    // ---- settings: small JSON values by key -------------------------------------------------------------------

    public function setting(string $key, mixed $default = null): mixed
    {
        $value = $this->value('SELECT value FROM settings WHERE key = ?', [$key]);

        return $value === null ? $default : json_decode((string) $value, true);
    }

    public function putSetting(string $key, mixed $value): void
    {
        $this->run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
            [$key, json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)]);
    }

    public function forgetSetting(string $key): void
    {
        $this->run('DELETE FROM settings WHERE key = ?', [$key]);
    }
}
