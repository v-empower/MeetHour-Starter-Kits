<?php
/**
 * Class loader for the plugin: MeetHour\StarterKit\<Name> is includes/<Name>.php (PSR-4).
 *
 * @package MeetHour\StarterKit
 */

defined( 'ABSPATH' ) || exit;

spl_autoload_register(
	static function ( string $class_name ): void {
		$prefix = 'MeetHour\\StarterKit\\';
		if ( ! str_starts_with( $class_name, $prefix ) ) {
			return;
		}
		$file = __DIR__ . '/' . str_replace( '\\', '/', substr( $class_name, strlen( $prefix ) ) ) . '.php';
		if ( is_file( $file ) ) {
			require $file;
		}
	}
);
