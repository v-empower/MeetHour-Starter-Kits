<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Kit;

use Drupal\Core\Site\Settings;

/**
 * The kit's settings (contract/kit-api.md › Environment): MEETHOUR_CLIENT_ID, HOST_ACCESS_CODE, KIT_THEME ...
 *
 * A value comes from the process environment (docker compose passes the kit folder's .env), else from settings.php:
 *
 * @code
 * $settings['meethour_kit']['MEETHOUR_CLIENT_ID'] = '...';
 * $settings['meethour_kit']['KIT_THEME'] = 'clinic';
 * @endcode
 */
final class KitEnv {

  /**
   * Values set by the tests; they win over everything.
   *
   * @var array<string, string|null>
   */
  private static array $overrides = [];

  public function __construct(private readonly Settings $settings) {}

  /**
   * A setting, trimmed; '' when it is not set anywhere.
   */
  public function get(string $key): string {
    if (array_key_exists($key, self::$overrides)) {
      return trim((string) self::$overrides[$key]);
    }
    $value = getenv($key);
    if ($value !== FALSE) {
      return trim($value);
    }
    $own = $this->settings->get('meethour_kit', []);

    return is_array($own) && is_scalar($own[$key] ?? NULL) ? trim((string) $own[$key]) : '';
  }

  /**
   * Tests: set values that win over the environment and settings.php.
   */
  public static function set(array $values): void {
    self::$overrides = array_merge(self::$overrides, $values);
  }

  /**
   * Tests: forget the values set with set().
   */
  public static function reset(): void {
    self::$overrides = [];
  }

}
