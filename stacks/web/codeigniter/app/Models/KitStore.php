<?php

declare(strict_types=1);

namespace App\Models;

use CodeIgniter\Database\BaseConnection;
use Config\Database;
use Throwable;

/**
 * The kit's data through CodeIgniter's database layer (SQLite3 driver, app/Config/Database.php): sessions, bookings,
 * orders, webhook_events and settings (key/value JSON: "seeded", the host's Meeting settings, the Meet Hour access
 * token). The tables come from app/Database/Migrations. Rows are plain arrays with the column names; the kit's logic
 * (App\Libraries\KitService) turns them into the contract's JSON objects. Swap the connection for MySQL or Postgres in
 * app/Config/Database.php when the kit grows.
 */
final class KitStore
{
    private static int $depth = 0;

    public static function db(): BaseConnection
    {
        $db = Database::connect();
        if ($db->DBDriver === 'SQLite3' && $db->connID === false) {
            $file = (string) $db->database;
            if ($file !== ':memory:' && ! is_dir(dirname($file))) {
                mkdir(dirname($file), 0775, true);
            }
            $db->initialize();
            if ($file !== ':memory:') {
                // Readers do not wait for the writer (the waiting room and host dashboard poll while people book).
                $db->simpleQuery('PRAGMA journal_mode = WAL');
            }
        }

        return $db;
    }

    /** @return list<array<string, mixed>> */
    public static function all(string $sql, array $params = []): array
    {
        return self::db()->query($sql, $params)->getResultArray();
    }

    /** @return array<string, mixed>|null */
    public static function one(string $sql, array $params = []): ?array
    {
        return self::db()->query($sql, $params)->getRowArray();
    }

    public static function value(string $sql, array $params = []): mixed
    {
        $row = self::one($sql, $params);

        return $row === null ? null : reset($row);
    }

    /** Run a change; the number of rows it changed. */
    public static function run(string $sql, array $params = []): int
    {
        $db = self::db();
        $db->query($sql, $params);

        return $db->affectedRows();
    }

    public static function insert(string $table, array $row): void
    {
        self::db()->table($table)->insert($row);
    }

    public static function update(string $table, string $id, array $row): int
    {
        $db = self::db();
        $db->table($table)->where('id', $id)->update($row);

        return $db->affectedRows();
    }

    /**
     * Run a change as one write transaction. BEGIN IMMEDIATE takes SQLite's write lock first, so checks (a free slot,
     * seats left) see every booking. Nested calls join the outer transaction.
     */
    public static function transaction(callable $fn): mixed
    {
        if (self::$depth > 0) {
            return $fn();
        }
        $db = self::db();
        $db->simpleQuery('BEGIN IMMEDIATE');
        self::$depth++;
        try {
            $result = $fn();
            $db->simpleQuery('COMMIT');

            return $result;
        } catch (Throwable $e) {
            $db->simpleQuery('ROLLBACK');

            throw $e;
        } finally {
            self::$depth--;
        }
    }

    // ---- settings: small JSON values by key -------------------------------------------------------------------

    public static function setting(string $key, mixed $default = null): mixed
    {
        $row = self::db()->table('settings')->select('value')->where('key', $key)->get()->getRowArray();

        return $row === null || $row['value'] === null ? $default : json_decode((string) $row['value'], true);
    }

    public static function putSetting(string $key, mixed $value): void
    {
        self::run(
            'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
            [$key, json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)],
        );
    }

    public static function forgetSetting(string $key): void
    {
        self::db()->table('settings')->where('key', $key)->delete();
    }
}
