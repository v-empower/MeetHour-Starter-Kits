<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Kit;

/**
 * Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons).
 *
 * The file resources/icons/feather.json is feather-icons 4.29.2 (MIT licence, https://feathericons.com). Templates
 * use the Twig function kit_icon() (src/Twig/KitTwigExtension.php).
 */
final class Icon {

  /**
   * The icons by name (SVG inner markup), read once.
   */
  private ?array $icons = NULL;

  public function __construct(private readonly Kit $kit) {}

  /**
   * An inline SVG icon; decorative unless it has a label.
   */
  public function svg(string $name, int $size = 22, ?string $label = NULL): string {
    $this->icons ??= json_decode((string) file_get_contents($this->kit->base() . '/resources/icons/feather.json'), TRUE) ?: [];
    $key = isset($this->icons[$name]) ? $name : 'circle';
    $a11y = $label !== NULL
      ? 'aria-hidden="false" focusable="false" role="img" aria-label="' . self::e($label) . '"'
      : 'aria-hidden="true" focusable="false"';
    $svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' . $size . '" height="' . $size . '" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
      . 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather feather-' . self::e($key) . '" ' . $a11y . '>' . ($this->icons[$key] ?? '') . '</svg>';

    return '<span style="display:inline-flex;line-height:0">' . $svg . '</span>';
  }

  /**
   * HTML-escaped text.
   */
  private static function e(string $text): string {
    return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
  }

}
