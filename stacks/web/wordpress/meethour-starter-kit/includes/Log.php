<?php

declare(strict_types=1);

namespace MeetHour\StarterKit;

/** One line per problem in the PHP error log (stderr in the Docker image: docker compose logs web shows it). */
final class Log {

	/** Tests: say nothing. */
	public static bool $quiet = false;

	public static function warning( string $message ): void {
		self::write( 'warning', $message );
	}

	public static function error( string $message ): void {
		self::write( 'error', $message );
	}

	private static function write( string $level, string $message ): void {
		if ( ! self::$quiet ) {
			error_log( sprintf( 'Meet Hour starter kit %s: %s', $level, $message ) ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log -- the kit's own problems, one line each
		}
	}
}
