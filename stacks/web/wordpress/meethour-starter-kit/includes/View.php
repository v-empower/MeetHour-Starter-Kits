<?php
/**
 * Page templates.
 *
 * @package MeetHour\StarterKit
 */

declare(strict_types=1);

namespace MeetHour\StarterKit;

/**
 * The plugin's templates (templates/*.php). A page is its template inside templates/layout.php: the frame with the
 * theme colours (light and dark), the header, the footer, the page data for the scripts (#kit-data) and the scripts.
 * Kit pages are whole documents of their own; they do not use the active WordPress theme.
 */
final class View {

	/**
	 * Tests: the plugin folder's URL path (null: from plugins_url()).
	 *
	 * @var string|null
	 */
	public static ?string $base_url = null;

	/**
	 * Render one template with these variables.
	 *
	 * @param string               $name Template name, e.g. "home" or "partials/shop".
	 * @param array<string, mixed> $vars Variables for the template.
	 */
	public static function render( string $name, array $vars = [] ): string {
		$__file = Kit::$base . '/templates/' . $name . '.php';
		extract( $vars, EXTR_SKIP ); // phpcs:ignore WordPress.PHP.DontExtract.extract_extract -- template variables
		ob_start();
		try {
			require $__file;
		} catch ( \Throwable $e ) {
			ob_end_clean();
			throw $e;
		}

		return (string) ob_get_clean();
	}

	/**
	 * A whole page. $frame: title (the tab title before the app name), page (data for assets/js, written as
	 * #kit-data), scripts (assets/ paths loaded after js/kit.js).
	 *
	 * @param string               $name  Template name.
	 * @param array<string, mixed> $vars  Variables for the template.
	 * @param array<string, mixed> $frame Title, page data and scripts.
	 */
	public static function page( string $name, array $vars = [], array $frame = [] ): string {
		$theme = Kit::theme();
		$u     = Kit::useCase();

		return self::render(
			'layout',
			[
				'title'       => null,
				'page'        => null,
				'scripts'     => [],
				...$frame,
				'content'     => self::render( $name, $vars ),
				'appName'     => Kit::appName(),
				'kitTheme'    => $theme,
				'kitUseCase'  => $u,
				'mode'        => Kit::mode(),
				'themeCss'    => Theme::css( $theme ),
				'description' => ( $theme['texts']['text2'] ?? '' ) ? $theme['texts']['text2'] : $theme['summary'],
				'bookLink'    => in_array( 'book', $u['pages'], true ) || 'queue' === $u['flow'],
				'bookLabel'   => Kit::fill( 'queue' === $u['flow'] ? $u['copy']['cta'] : $u['copy']['book']['title'] ),
			]
		);
	}

	/**
	 * Root-relative URL of a file in the plugin folder (assets, theme photos), so it works on whatever host and port
	 * the browser used. Assets carry their modification time, so browsers fetch a changed file again.
	 *
	 * @param string $path Path inside the plugin folder, e.g. "assets/css/kit.css".
	 */
	public static function url( string $path ): string {
		$base = self::$base_url ?? wp_make_link_relative( plugins_url( '/', Kit::$base . '/meethour-starter-kit.php' ) );
		$file = Kit::$base . '/' . ltrim( $path, '/' );

		return rtrim( $base, '/' ) . '/' . ltrim( $path, '/' ) . ( str_starts_with( $path, 'assets/' ) && is_file( $file ) ? '?ver=' . filemtime( $file ) : '' );
	}

	/**
	 * URL of a file in assets/ ("css/kit.css", "js/book.js").
	 *
	 * @param string $path Path inside assets/.
	 */
	public static function asset( string $path ): string {
		return self::url( 'assets/' . ltrim( $path, '/' ) );
	}

	/**
	 * Data for a <script type="application/json"> element (safe inside HTML: <, >, & and quotes are escaped).
	 *
	 * @param mixed $data Page data.
	 */
	public static function json( mixed $data ): string {
		return (string) wp_json_encode( $data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR );
	}
}
