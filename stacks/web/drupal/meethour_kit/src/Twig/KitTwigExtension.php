<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Twig;

use Drupal\Core\Extension\ExtensionPathResolver;
use Drupal\meethour_kit\Kit\Icon;
use Drupal\meethour_kit\Kit\Kit;
use Drupal\meethour_kit\Kit\Money;
use Symfony\Component\HttpFoundation\RequestStack;
use Twig\Extension\AbstractExtension;
use Twig\TwigFilter;
use Twig\TwigFunction;

/**
 * What the kit templates need besides plain Twig, all named kit_* so nothing clashes with Drupal's own Twig functions.
 *
 * Functions: kit_icon() (Feather icons), kit_fill() (a use case text with {noun}, {host} ... filled in), kit_asset()
 * (a file of the module's assets/ folder with its modification time, so browsers fetch a changed file again).
 * Filters: |kit_money (minor units as "$32.00") and |kit_json (page data inside a <script type="application/json">).
 */
final class KitTwigExtension extends AbstractExtension {

  public function __construct(
    private readonly Kit $kit,
    private readonly Icon $icon,
    private readonly ExtensionPathResolver $paths,
    private readonly RequestStack $requests,
  ) {}

  /**
   * {@inheritdoc}
   */
  public function getFunctions(): array {
    return [
      new TwigFunction('kit_icon', $this->icon->svg(...), ['is_safe' => ['html']]),
      new TwigFunction('kit_fill', $this->kit->fill(...)),
      new TwigFunction('kit_asset', $this->asset(...)),
    ];
  }

  /**
   * {@inheritdoc}
   */
  public function getFilters(): array {
    return [
      new TwigFilter('kit_money', Money::format(...)),
      new TwigFilter('kit_json', self::json(...), ['is_safe' => ['html']]),
    ];
  }

  /**
   * Root-relative URL of a file in the module's assets/ folder, with ?v=<modification time>.
   */
  public function asset(string $path): string {
    $file = $this->kit->base() . '/assets/' . ltrim($path, '/');
    $base = $this->requests->getCurrentRequest()?->getBasePath() ?? '';

    return $base . '/' . $this->paths->getPath('module', 'meethour_kit') . '/assets/' . ltrim($path, '/') . (is_file($file) ? '?v=' . filemtime($file) : '');
  }

  /**
   * JSON that is safe inside HTML: <, >, & and quotes are escaped.
   */
  public static function json(mixed $data): string {
    return json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
  }

}
