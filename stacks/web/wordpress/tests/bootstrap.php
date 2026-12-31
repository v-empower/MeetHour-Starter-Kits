<?php
/**
 * PHPUnit (vendor/, from Composer), the WordPress functions the plugin calls (tests/wp-stubs.php: plain PHPUnit, no
 * WordPress install or database needed) and the plugin's classes.
 *
 * @package MeetHour\StarterKit
 */

declare(strict_types=1);

define( 'ABSPATH', sys_get_temp_dir() . '/meethour-kit-wordpress/' );
define( 'WP_CONTENT_DIR', ABSPATH . 'wp-content' );

require dirname( __DIR__ ) . '/vendor/autoload.php';
require __DIR__ . '/wp-stubs.php';
require dirname( __DIR__ ) . '/meethour-starter-kit/includes/autoload.php';

MeetHour\StarterKit\Kit::$base       = dirname( __DIR__ ) . '/meethour-starter-kit';
MeetHour\StarterKit\View::$base_url = '/wp-content/plugins/meethour-starter-kit/';
