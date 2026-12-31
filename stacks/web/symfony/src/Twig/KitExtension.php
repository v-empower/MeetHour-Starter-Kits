<?php

declare(strict_types=1);

namespace App\Twig;

use App\Kit\Icon;
use App\Kit\Kit;
use App\Kit\Money;
use Twig\Extension\AbstractExtension;
use Twig\TwigFilter;
use Twig\TwigFunction;

/**
 * What the templates need besides plain Twig: icon() (Feather icons), fill() (a use case text with {noun}, {host} ...
 * filled in), kit_asset() (a public/ file with its modification time, so browsers fetch a changed file again),
 * |money (minor units as "$32.00") and |kit_json (page data inside a <script type="application/json"> element).
 */
final class KitExtension extends AbstractExtension
{
    public function __construct(private readonly Kit $kit, private readonly Icon $icon) {}

    public function getFunctions(): array
    {
        return [
            new TwigFunction('icon', $this->icon->svg(...), ['is_safe' => ['html']]),
            new TwigFunction('fill', $this->kit->fill(...)),
            new TwigFunction('kit_asset', $this->asset(...)),
        ];
    }

    public function getFilters(): array
    {
        return [
            new TwigFilter('money', Money::format(...)),
            new TwigFilter('kit_json', self::json(...), ['is_safe' => ['html']]),
        ];
    }

    /** Root-relative URL of a file in public/, with ?v=<modification time>. */
    public function asset(string $path): string
    {
        $file = $this->kit->base().'/public/'.ltrim($path, '/');

        return '/'.ltrim($path, '/').(is_file($file) ? '?v='.filemtime($file) : '');
    }

    /** JSON that is safe inside HTML: <, >, & and quotes are escaped. */
    public static function json(mixed $data): string
    {
        return json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    }
}
