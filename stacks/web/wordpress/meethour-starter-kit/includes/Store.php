<?php

declare(strict_types=1);

namespace MeetHour\StarterKit;

use PDO;
use Throwable;

/**
 * The kit's data: one SQLite file through PDO, separate from the WordPress database (KIT_DB_PATH; the Docker image keeps
 * it in the kit-data volume, outside the web root; default wp-content/meethour-starter-kit/kit.sqlite). The tables are created on first use:
 * sessions, bookings, orders, webhook_events and settings (key/value JSON: "seeded", the host's Meeting settings,
 * the Meet Hour access token). Swap it for your own database when the kit grows.
 */
final class Store {

	private static ?PDO $pdo = null;

	private static int $depth = 0;

	/** Tests: another database (":memory:"). */
	public static ?string $path = null;

	private const SCHEMA = <<<'SQL'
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
		);
		CREATE INDEX IF NOT EXISTS sessions_starts_at ON sessions (starts_at);
		CREATE INDEX IF NOT EXISTS sessions_meeting_id ON sessions (meeting_id);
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
		);
		CREATE INDEX IF NOT EXISTS bookings_session ON bookings (session_id);
		CREATE INDEX IF NOT EXISTS bookings_status ON bookings (status);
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
		);
		CREATE INDEX IF NOT EXISTS orders_created ON orders (created_at);
		CREATE TABLE IF NOT EXISTS webhook_events (
			seq INTEGER PRIMARY KEY AUTOINCREMENT,
			event_id TEXT NOT NULL,
			type TEXT NOT NULL,
			meeting_id TEXT NOT NULL DEFAULT '',
			received_at TEXT NOT NULL,
			verified INTEGER NOT NULL DEFAULT 1,
			data TEXT
		);
		CREATE TABLE IF NOT EXISTS settings (
			key TEXT PRIMARY KEY,
			value TEXT
		);
		SQL;

	public static function pdo(): PDO {
		if ( null !== self::$pdo ) {
			return self::$pdo;
		}
		$path = self::$path ?? Kit::first( Settings::get( 'KIT_DB_PATH' ), self::defaultPath() );
		if ( ':memory:' !== $path && ! is_dir( dirname( $path ) ) ) {
			self::makeDataFolder( dirname( $path ) );
		}
		$pdo = new PDO(
			'sqlite:' . $path,
			null,
			null,
			[
				PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
				PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
				PDO::ATTR_TIMEOUT            => 10, // wait up to 10 s for another request's write
			]
		);
		if ( ':memory:' !== $path ) {
			$pdo->exec( 'PRAGMA journal_mode = WAL' ); // readers do not wait for the writer
		}
		$pdo->exec( 'PRAGMA foreign_keys = ON' );
		$pdo->exec( self::SCHEMA );

		self::$pdo = $pdo;

		return $pdo;
	}

	/** wp-content/meethour-starter-kit/kit.sqlite when KIT_DB_PATH is not set. */
	private static function defaultPath(): string {
		$content = defined( 'WP_CONTENT_DIR' ) ? (string) WP_CONTENT_DIR : dirname( Kit::$base, 2 );

		return $content . '/meethour-starter-kit/kit.sqlite';
	}

	/** The data folder, closed to web visitors on Apache (.htaccess) and without a listing elsewhere (index.php). */
	private static function makeDataFolder( string $dir ): void {
		wp_mkdir_p( $dir );
        // phpcs:disable WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents -- WP_Filesystem is not loaded on the front end
		file_put_contents( $dir . '/.htaccess', "Require all denied\n" );
		file_put_contents( $dir . '/index.php', "<?php\n// Silence is golden.\n" );
        // phpcs:enable
	}

	/** Close the connection (tests start each test with a new database). */
	public static function reset(): void {
		self::$pdo   = null;
		self::$depth = 0;
	}

	public static function all( string $sql, array $params = [] ): array {
		$st = self::pdo()->prepare( $sql );
		$st->execute( $params );

		return $st->fetchAll();
	}

	public static function one( string $sql, array $params = [] ): ?array {
		$st = self::pdo()->prepare( $sql );
		$st->execute( $params );
		$row = $st->fetch();

		return false === $row ? null : $row;
	}

	public static function value( string $sql, array $params = [] ): mixed {
		$st = self::pdo()->prepare( $sql );
		$st->execute( $params );
		$v = $st->fetchColumn();

		return false === $v ? null : $v;
	}

	/** Run a change; the number of rows it changed. */
	public static function run( string $sql, array $params = [] ): int {
		$st = self::pdo()->prepare( $sql );
		$st->execute( $params );

		return $st->rowCount();
	}

	public static function insert( string $table, array $row ): void {
		$cols = array_keys( $row );
		self::run( 'INSERT INTO ' . $table . ' (' . implode( ', ', $cols ) . ') VALUES (' . implode( ', ', array_fill( 0, count( $cols ), '?' ) ) . ')', array_values( $row ) );
	}

	public static function update( string $table, string $id, array $row ): int {
		$set = implode( ', ', array_map( fn ( $c ) => "$c = ?", array_keys( $row ) ) );

		return self::run( "UPDATE $table SET $set WHERE id = ?", [ ...array_values( $row ), $id ] );
	}

	/**
	 * Run a change as one write transaction. BEGIN IMMEDIATE takes SQLite's write lock first, so checks (a free slot,
	 * seats left) see every booking. Nested calls join the outer transaction.
	 */
	public static function transaction( callable $callback ): mixed {
		if ( self::$depth > 0 ) {
			return $callback();
		}
		$pdo = self::pdo();
		$pdo->exec( 'BEGIN IMMEDIATE' );
		++self::$depth;
		try {
			$result = $callback();
			$pdo->exec( 'COMMIT' );

			return $result;
		} catch ( Throwable $e ) {
			$pdo->exec( 'ROLLBACK' );
			throw $e;
		} finally {
			--self::$depth;
		}
	}

	// ---- settings: small JSON values by key -------------------------------------------------------------------

	public static function setting( string $key, mixed $fallback = null ): mixed {
		$value = self::value( 'SELECT value FROM settings WHERE key = ?', [ $key ] );

		return null === $value ? $fallback : json_decode( (string) $value, true );
	}

	public static function putSetting( string $key, mixed $value ): void {
		self::run(
			'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
			[ $key, wp_json_encode( $value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) ]
		);
	}

	public static function forgetSetting( string $key ): void {
		self::run( 'DELETE FROM settings WHERE key = ?', [ $key ] );
	}
}
