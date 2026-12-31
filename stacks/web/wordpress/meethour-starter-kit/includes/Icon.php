<?php

declare(strict_types=1);

namespace MeetHour\StarterKit;

/**
 * Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons).
 * resources/icons/feather.json is feather-icons 4.29.2 (MIT licence, https://feathericons.com).
 */
final class Icon {

	private static ?array $icons = null;

	public static function svg( string $name, int $size = 22, ?string $label = null ): string {
		self::$icons ??= (array) json_decode( (string) file_get_contents( Kit::$base . '/resources/icons/feather.json' ), true ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- a file of the plugin
		$key           = isset( self::$icons[ $name ] ) ? $name : 'circle';
		$a11y          = null !== $label
			? 'aria-hidden="false" focusable="false" role="img" aria-label="' . esc_attr( $label ) . '"'
			: 'aria-hidden="true" focusable="false"';
		$svg           = '<svg xmlns="http://www.w3.org/2000/svg" width="' . $size . '" height="' . $size . '" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
			. 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather feather-' . esc_attr( $key ) . '" ' . $a11y . '>' . ( self::$icons[ $key ] ?? '' ) . '</svg>';

		return '<span style="display:inline-flex;line-height:0">' . $svg . '</span>';
	}
}
