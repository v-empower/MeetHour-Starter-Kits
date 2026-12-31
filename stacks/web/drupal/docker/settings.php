<?php

/**
 * @file
 * Drupal settings of the kit's Docker image.
 *
 * The site's SQLite database, public files, hash salt and config sync folder are in the kit-data volume
 * (/var/lib/meethour-kit); docker/kit-entrypoint.sh makes the salt and installs the site on the first start. The kit's
 * own settings (MEETHOUR_CLIENT_ID, HOST_ACCESS_CODE, KIT_THEME ...) come from the environment (the kit's .env).
 */

$kit_data = getenv('KIT_DATA_DIR') ?: '/var/lib/meethour-kit';

$databases['default']['default'] = [
  'driver' => 'sqlite',
  'database' => $kit_data . '/drupal.sqlite',
  'namespace' => 'Drupal\\sqlite\\Driver\\Database\\sqlite',
  'autoload' => 'core/modules/sqlite/src/Driver/Database/sqlite/',
  // Wait up to 10 s for another request's write instead of failing at once.
  'pdo' => [\PDO::ATTR_TIMEOUT => 10],
];

$settings['hash_salt'] = is_file($kit_data . '/hash_salt.txt') ? trim((string) file_get_contents($kit_data . '/hash_salt.txt')) : '';
$settings['config_sync_directory'] = $kit_data . '/config/sync';
// The image links sites/default/files to the volume.
$settings['file_public_path'] = 'sites/default/files';
$settings['file_private_path'] = $kit_data . '/private';
$settings['update_free_access'] = FALSE;
$settings['rebuild_access'] = FALSE;
$settings['skip_permissions_hardening'] = TRUE;
$settings['file_scan_ignore_directories'] = ['node_modules', 'bower_components'];
$settings['entity_update_batch_size'] = 50;
$settings['entity_update_backup'] = TRUE;
$settings['state_cache'] = TRUE;

// Host names this site answers to, comma-separated regular expressions (for example ^kit\.example\.com$). Left open by
// default so the mobile app can reach the kit at your computer's network address; set it in production.
if ($trusted = getenv('DRUPAL_TRUSTED_HOST_PATTERNS')) {
  $settings['trusted_host_patterns'] = array_values(array_filter(array_map('trim', explode(',', $trusted))));
}
