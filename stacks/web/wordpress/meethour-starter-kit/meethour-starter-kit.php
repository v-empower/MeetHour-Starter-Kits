<?php
/**
 * Plugin Name:       Meet Hour Starter Kit
 * Plugin URI:        https://github.com/v-empower/MeetHour-Starter-Kits
 * Description:       A video app on Meet Hour: home, booking, waiting room, the meeting and a host dashboard at /, /book, /visit and /host, and the kit API at /api/kit/* for the web pages and the mobile app.
 * Version:           1.1.0
 * Requires at least: 6.5
 * Requires PHP:      8.2
 * Author:            Meet Hour
 * Author URI:        https://meethour.io
 * License:           Apache-2.0
 * License URI:       https://www.apache.org/licenses/LICENSE-2.0
 * Text Domain:       meethour-starter-kit
 *
 * @package MeetHour\StarterKit
 */

defined( 'ABSPATH' ) || exit;

require_once __DIR__ . '/includes/autoload.php';

MeetHour\StarterKit\Plugin::boot( __FILE__ );
