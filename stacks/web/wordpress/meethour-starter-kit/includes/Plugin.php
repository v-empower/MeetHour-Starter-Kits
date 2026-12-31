<?php
/**
 * WordPress glue: rewrite rules, the request hook, activation.
 *
 * @package MeetHour\StarterKit
 */

declare(strict_types=1);

namespace MeetHour\StarterKit;

use MeetHour\StarterKit\Http\Request;
use MeetHour\StarterKit\Http\Response;

/**
 * Hooks the kit into WordPress. Rewrite rules send the kit's paths (the front page, /book, /visit/..., /host, the
 * theme photos, /api/kit/* and the two webhook receivers) to index.php?meethour_kit=...; on parse_request the plugin
 * answers them itself (App::handle) and stops, before WordPress queries posts or loads the theme. Every other path
 * stays WordPress's (posts, pages, wp-admin, the REST API at /wp-json).
 */
final class Plugin {

	/** The query variable the rewrite rules set. */
	public const QUERY_VAR = 'meethour_kit';

	/** Change this when RULES change: the rules are then written again (flush_rewrite_rules) on the next request. */
	public const RULES_VERSION = '1.1.0-1';

	/** Option that remembers which RULES_VERSION is written. */
	public const RULES_OPTION = 'meethour_kit_rules';

	/**
	 * The kit's paths as rewrite rules (regex without the leading slash → value of meethour_kit). "$" is the front page
	 * (WordPress matches an empty path against that rule only).
	 */
	public const RULES = [
		'api/kit(/.*)?$'                    => 'api',
		'api/webhooks/(meethour|stripe)/?$' => 'webhook',
		'book/?$'                           => 'page',
		'visit(/.*)?$'                      => 'page',
		'host(/.*)?$'                       => 'page',
		'themes/[A-Za-z0-9_-]+\.jpg$'       => 'photo',
		'$'                                 => 'home',
	];

	/**
	 * Query-string requests WordPress keeps answering on the front page (post previews, ?p= links, the REST API without
	 * pretty permalinks, feeds, search). Everything else on "/" is the kit's home page.
	 */
	public const WORDPRESS_QUERY_VARS = [ 'p', 'page_id', 'preview', 'rest_route', 'feed', 's', 'attachment_id' ];

	/**
	 * Start the plugin: called once from meethour-starter-kit.php.
	 *
	 * @param string $file The main plugin file.
	 */
	public static function boot( string $file ): void {
		Kit::$base = dirname( $file );
		add_action( 'init', [ self::class, 'add_rewrite_rules' ] );
		add_filter( 'query_vars', [ self::class, 'query_vars' ] );
		add_action( 'parse_request', [ self::class, 'parse_request' ], 0 );
		add_filter( 'plugin_action_links_' . plugin_basename( $file ), [ self::class, 'action_links' ] );
		register_activation_hook( $file, [ self::class, 'activate' ] );
		register_deactivation_hook( $file, [ self::class, 'deactivate' ] );
	}

	/** Register the rules; write them again when this version of the plugin has other rules than the saved ones. */
	public static function add_rewrite_rules(): void {
		foreach ( self::RULES as $regex => $route ) {
			add_rewrite_rule( $regex, 'index.php?' . self::QUERY_VAR . '=' . $route, 'top' );
		}
		if ( get_option( self::RULES_OPTION ) !== self::RULES_VERSION ) {
			flush_rewrite_rules( false );
			update_option( self::RULES_OPTION, self::RULES_VERSION );
		}
	}

	/**
	 * Make meethour_kit a public query variable.
	 *
	 * @param array<int, string> $vars Public query variables.
	 * @return array<int, string>
	 */
	public static function query_vars( array $vars ): array {
		$vars[] = self::QUERY_VAR;

		return $vars;
	}

	/**
	 * The kit's answer for this request, or null when it is WordPress's.
	 *
	 * @param \WP $wp The request WordPress parsed.
	 */
	public static function handle( \WP $wp ): ?Response {
		$route = $wp->query_vars[ self::QUERY_VAR ] ?? null;
		if ( null === $route ) {
			// Rules not written yet (first request after activation on some hosts): the front page is still the kit's.
			if ( '' !== $wp->request ) {
				return null;
			}
			$route = 'home';
		}
		if ( 'home' === $route && array_intersect_key( $wp->query_vars, array_flip( self::WORDPRESS_QUERY_VARS ) ) ) {
			return null;
		}

		return App::handle( Request::fromGlobals() );
	}

	/**
	 * On parse_request: answer the kit's paths and stop.
	 *
	 * @param \WP $wp The request WordPress parsed.
	 */
	public static function parse_request( \WP $wp ): void {
		$response = self::handle( $wp );
		if ( null === $response ) {
			return;
		}
		$response->send();
		exit;
	}

	/**
	 * A "Host dashboard" link on the Plugins screen.
	 *
	 * @param array<int|string, string> $links Action links.
	 * @return array<int|string, string>
	 */
	public static function action_links( array $links ): array {
		$links[] = '<a href="' . esc_url( home_url( '/host' ) ) . '">' . esc_html__( 'Host dashboard', 'meethour-starter-kit' ) . '</a>';

		return $links;
	}

	/** Activation: write the rules at once. */
	public static function activate(): void {
		foreach ( self::RULES as $regex => $route ) {
			add_rewrite_rule( $regex, 'index.php?' . self::QUERY_VAR . '=' . $route, 'top' );
		}
		flush_rewrite_rules( false );
		update_option( self::RULES_OPTION, self::RULES_VERSION );
	}

	/** Deactivation: WordPress writes its rules again, without the kit's, on the next request. */
	public static function deactivate(): void {
		delete_option( 'rewrite_rules' );
		delete_option( self::RULES_OPTION );
	}
}
