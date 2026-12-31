<?php

declare(strict_types=1);

namespace App\Kit;

/**
 * Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons).
 * resources/icons/feather.json is feather-icons 4.29.2 (MIT licence, https://feathericons.com). Templates use the
 * Twig function icon() (src/Twig/KitExtension.php).
 */
final class Icon
{
    private ?array $icons = null;

    public function __construct(private readonly string $projectDir) {}

    public function svg(string $name, int $size = 22, ?string $label = null): string
    {
        $this->icons ??= json_decode((string) file_get_contents($this->projectDir.'/resources/icons/feather.json'), true) ?: [];
        $key = isset($this->icons[$name]) ? $name : 'circle';
        $a11y = $label !== null
            ? 'aria-hidden="false" focusable="false" role="img" aria-label="'.self::e($label).'"'
            : 'aria-hidden="true" focusable="false"';
        $svg = '<svg xmlns="http://www.w3.org/2000/svg" width="'.$size.'" height="'.$size.'" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
            .'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather feather-'.self::e($key).'" '.$a11y.'>'.($this->icons[$key] ?? '').'</svg>';

        return '<span style="display:inline-flex;line-height:0">'.$svg.'</span>';
    }

    private static function e(string $text): string
    {
        return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }
}
