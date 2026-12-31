<?php
/**
 * The WordPress functions and classes the plugin uses, as small stand-ins for the tests. They behave like WordPress's
 * own for what the plugin needs (escaping, JSON, the HTTP API shape, hooks and rewrite rules recorded in WpStub).
 * The real WordPress runs in the Docker image (scripts/stack.mjs smoke).
 *
 * @package MeetHour\StarterKit
 */

// phpcs:disable

/** What the plugin registered with WordPress, for the tests to look at. */
final class WpStub {
	/** @var array<string, list<callable>> */
	public static array $actions = [];
	/** @var array<string, list<callable>> */
	public static array $filters = [];
	/** @var array<string, string> regex => query */
	public static array $rules = [];
	/** @var array<string, mixed> */
	public static array $options = [];
	public static int $flushes = 0;
	/** @var array<string, callable> */
	public static array $activation = [];
	/** @var array<string, callable> */
	public static array $deactivation = [];
	/** @var callable|null fn (string $url, array $args): array|WP_Error */
	public static $http = null;

	public static function reset(): void {
		self::$actions = self::$filters = self::$rules = self::$options = self::$activation = self::$deactivation = [];
		self::$flushes = 0;
		self::$http    = null;
	}
}

class WP {
	/** @var array<string, mixed> */
	public $query_vars = [];
	/** @var string */
	public $request = '';
	/** @var string */
	public $matched_rule = '';
}

class WP_Error {
	public function __construct( private string $code = '', private string $message = '' ) {}
	public function get_error_message(): string {
		return $this->message;
	}
	public function get_error_code(): string {
		return $this->code;
	}
}

function esc_html( $text ): string {
	return htmlspecialchars( (string) $text, ENT_QUOTES, 'UTF-8', false );
}

function esc_attr( $text ): string {
	return htmlspecialchars( (string) $text, ENT_QUOTES, 'UTF-8', false );
}

function esc_html__( $text, $domain = 'default' ): string {
	return esc_html( $text );
}

/** Like WordPress: only known schemes (or a relative URL), & as &#038; and ' as &#039;. */
function esc_url( $url ): string {
	$url = trim( (string) $url );
	if ( '' === $url ) {
		return '';
	}
	if ( preg_match( '#^([a-z][a-z0-9+.-]*):#i', $url, $m ) && ! in_array( strtolower( $m[1] ), [ 'http', 'https', 'mailto', 'tel' ], true ) ) {
		return '';
	}
	$url = str_replace( [ ' ', '"', '<', '>' ], [ '%20', '%22', '%3C', '%3E' ], $url );

	return str_replace( [ '&amp;', '&', "'" ], [ '&#038;', '&#038;', '&#039;' ], $url );
}

function wp_json_encode( $value, $flags = 0, $depth = 512 ) {
	return json_encode( $value, $flags, $depth );
}

function wp_unslash( $value ) {
	return is_array( $value ) ? array_map( 'wp_unslash', $value ) : ( is_string( $value ) ? stripslashes( $value ) : $value );
}

function wp_parse_url( $url, $component = -1 ) {
	return parse_url( $url, $component );
}

function wp_mkdir_p( $target ): bool {
	return is_dir( $target ) || mkdir( $target, 0775, true );
}

function plugins_url( $path = '', $plugin = '' ): string {
	return 'http://localhost:8000/wp-content/plugins/' . basename( dirname( (string) $plugin ) ) . '/' . ltrim( (string) $path, '/' );
}

function plugin_basename( $file ): string {
	return basename( dirname( (string) $file ) ) . '/' . basename( (string) $file );
}

function wp_make_link_relative( $link ): string {
	return (string) preg_replace( '|^(https?:)?//[^/]+(/?.*)|i', '$2', (string) $link );
}

function home_url( $path = '' ): string {
	return 'http://localhost:8000/' . ltrim( (string) $path, '/' );
}

function add_action( $hook, $callback, $priority = 10, $args = 1 ): bool {
	WpStub::$actions[ $hook ][] = $callback;

	return true;
}

function add_filter( $hook, $callback, $priority = 10, $args = 1 ): bool {
	WpStub::$filters[ $hook ][] = $callback;

	return true;
}

function do_action( $hook, ...$args ): void {
	foreach ( WpStub::$actions[ $hook ] ?? [] as $callback ) {
		$callback( ...$args );
	}
}

function apply_filters( $hook, $value, ...$args ) {
	foreach ( WpStub::$filters[ $hook ] ?? [] as $callback ) {
		$value = $callback( $value, ...$args );
	}

	return $value;
}

function register_activation_hook( $file, $callback ): void {
	WpStub::$activation[ $file ] = $callback;
}

function register_deactivation_hook( $file, $callback ): void {
	WpStub::$deactivation[ $file ] = $callback;
}

function add_rewrite_rule( $regex, $query, $after = 'bottom' ): void {
	WpStub::$rules[ $regex ] = $query;
}

function flush_rewrite_rules( $hard = true ): void {
	WpStub::$flushes++;
}

function get_option( $name, $default = false ) {
	return WpStub::$options[ $name ] ?? $default;
}

function update_option( $name, $value, $autoload = null ): bool {
	WpStub::$options[ $name ] = $value;

	return true;
}

function delete_option( $name ): bool {
	unset( WpStub::$options[ $name ] );

	return true;
}

function is_wp_error( $thing ): bool {
	return $thing instanceof WP_Error;
}

/** The HTTP API: answered by WpStub::$http (the tests never reach the network). */
function wp_remote_request( $url, $args = [] ) {
	if ( null === WpStub::$http ) {
		return new WP_Error( 'http_request_failed', 'No HTTP in the tests' );
	}

	return ( WpStub::$http )( $url, $args );
}

function wp_remote_retrieve_response_code( $response ) {
	return is_array( $response ) ? ( $response['response']['code'] ?? '' ) : '';
}

function wp_remote_retrieve_body( $response ): string {
	return is_array( $response ) ? (string) ( $response['body'] ?? '' ) : '';
}
