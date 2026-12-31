<?php
/**
 * The kit's settings (contract/kit-api.md › Environment).
 *
 * @package MeetHour\StarterKit
 */

declare(strict_types=1);

namespace MeetHour\StarterKit;

/**
 * A setting comes from a constant in wp-config.php (define( 'MEETHOUR_CLIENT_ID', '...' );), else from the process
 * environment (docker compose passes the kit folder's .env to the container). Values are trimmed; '' when not set.
 */
final class Settings {

	/**
	 * Values set by the tests; they win over everything.
	 *
	 * @var array<string, string|null>
	 */
	private static array $overrides = [];

	/**
	 * A setting, trimmed; '' when it is not set anywhere.
	 *
	 * @param string $key Setting name, e.g. MEETHOUR_CLIENT_ID.
	 */
	public static function get( string $key ): string {
		if ( array_key_exists( $key, self::$overrides ) ) {
			return trim( (string) self::$overrides[ $key ] );
		}
		if ( defined( $key ) ) {
			$value = constant( $key );

			return is_scalar( $value ) ? trim( (string) $value ) : '';
		}
		$value = getenv( $key );

		return false !== $value ? trim( $value ) : '';
	}

	/**
	 * Tests: set values that win over wp-config.php and the environment.
	 *
	 * @param array<string, string|null> $values Settings by name.
	 */
	public static function set( array $values ): void {
		self::$overrides = array_merge( self::$overrides, $values );
	}

	/** Tests: forget the values set with set(). */
	public static function reset(): void {
		self::$overrides = [];
	}
}
