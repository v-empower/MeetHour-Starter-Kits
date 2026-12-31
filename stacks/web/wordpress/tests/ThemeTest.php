<?php

declare(strict_types=1);

namespace Tests;

use MeetHour\StarterKit\Settings;
use MeetHour\StarterKit\Kit;
use MeetHour\StarterKit\Theme;

/** Themes (the 22 dashboard themes and My brand), the colour maths, the use case choice and the .env files. */
final class ThemeTest extends TestCase
{
    private static function corporate(): array
    {
        foreach (Kit::catalog()['themes'] as $t) {
            if ($t['key'] === 'corporate') {
                return $t;
            }
        }
        self::fail('no corporate theme');
    }

    public function test_reads_all_22_dashboard_themes(): void
    {
        $this->assertCount(22, Kit::catalog()['themes']);
        $this->assertSame('clinic', Kit::theme()['key']);
    }

    public function test_keeps_buttons_and_text_readable_in_every_theme_light_and_dark(): void
    {
        foreach (Kit::catalog()['themes'] as $t) {
            ['light' => $light, 'dark' => $dark] = Theme::tokens($t);
            $this->assertGreaterThanOrEqual(4.5, Theme::contrast($light['--primary'], $light['--on-primary']), $t['key']);
            $this->assertGreaterThanOrEqual(7, Theme::contrast($light['--text'], $light['--bg']), $t['key']);
            $this->assertGreaterThanOrEqual(7, Theme::contrast($dark['--text'], $dark['--bg']), $t['key']);
            $this->assertGreaterThanOrEqual(4.5, Theme::contrast($light['--band-text'], $light['--band-bg']), $t['key']);
            $this->assertGreaterThanOrEqual(4.5, Theme::contrast($light['--link'], $light['--bg']), $t['key']);
        }
    }

    public function test_computes_the_same_tokens_as_the_other_kit_stacks(): void
    {
        // tests/fixtures/theme-tokens.json: the Next.js kit's lib/theme.ts output for the 22 themes.
        $expected = json_decode((string) file_get_contents(__DIR__.'/fixtures/theme-tokens.json'), true);
        foreach (Kit::catalog()['themes'] as $t) {
            $this->assertSame($expected[$t['key']], Theme::tokens($t), $t['key']);
        }
    }

    public function test_colour_maths(): void
    {
        $this->assertSame([255, 136, 0], Theme::hexToRgb('#f80'));
        $this->assertSame([0, 0, 0], Theme::hexToRgb('nothing'));
        $this->assertSame('#808080', Theme::mix('#000000', '#ffffff', 0.5));
        $this->assertEqualsWithDelta(21.0, Theme::contrast('#000000', '#ffffff'), 0.001);
        $this->assertGreaterThanOrEqual(4.5, Theme::contrast(Theme::readableOn('#ffcc00', '#ffffff'), '#ffffff'));
        $this->assertSame('#000000', Theme::safe('red;}</style>'));
    }

    public function test_kit_theme_overrides_kit_config_and_unknown_keys_fall_back_to_clinic(): void
    {
        $this->theme('legal');
        $this->assertSame('legal', Kit::theme()['key']);
        $this->theme('no-such-theme');
        $this->assertSame('clinic', Kit::theme()['key']);
    }

    public function test_use_case_comes_from_kit_use_case_then_kit_config_then_the_theme_default(): void
    {
        $this->writeKitConfig(['theme' => 'education']);
        $this->assertSame('classroom', Kit::useCase()['key']);
        $this->writeKitConfig(['theme' => 'education', 'useCase' => 'webinar']);
        $this->assertSame('webinar', Kit::useCase()['key']);
        $this->useCase('booking');
        $this->assertSame('booking', Kit::useCase()['key']);
        $this->useCase('no-such-use-case');
        $this->assertSame('telehealth', Kit::useCase()['key']);
    }

    public function test_my_brand_kits_use_the_brand_over_the_corporate_theme(): void
    {
        $this->writeKitConfig(['theme' => 'my-brand', 'useCase' => 'telehealth', 'brand' => [
            'name' => 'Acme Care', 'logo' => 'https://example.com/logo.png', 'colors' => ['primary' => '#7c3aed'],
            'texts' => ['text1' => 'Care from home', 'text2' => ''],
        ]]);
        $t = Kit::theme();
        $this->assertSame('my-brand', $t['key']);
        $this->assertSame('#7c3aed', $t['colors']['primary']);
        $this->assertNotEmpty($t['colors']['dark']);
        $this->assertSame('Care from home', $t['texts']['text1']);
        $this->assertNotSame('', $t['texts']['text2']);
        $this->assertSame('Acme Care', Kit::appName());
    }

    public function test_my_brand_from_the_environment_over_the_corporate_theme(): void
    {
        $this->theme('my-brand');
        $this->env(['KIT_BRAND_NAME' => 'Bright Dental', 'KIT_BRAND_PRIMARY' => ' #0EA5E9 ', 'KIT_BRAND_ACCENT' => '#f59e0b', 'KIT_BRAND_LOGO_URL' => 'https://example.com/bright.svg']);
        $corporate = self::corporate();
        $t = Kit::theme();
        $this->assertSame('my-brand', $t['key']);
        $this->assertSame('Bright Dental', $t['name']);
        $this->assertSame('Bright Dental', Kit::appName());
        // dark = primary x 0.45 per channel: 0e a5 e9 -> 06 4a 69
        $this->assertSame(['primary' => '#0ea5e9', 'primary_hover' => '#0ea5e9', 'dark' => '#064a69', 'accent' => '#f59e0b', 'on_primary' => '#ffffff'], $t['colors']);
        $this->assertSame('https://example.com/bright.svg', $t['logo']);
        $this->assertSame($corporate['texts'], $t['texts']);
        $this->assertSame($corporate['photo'], $t['photo']);
        $this->assertSame($corporate['featureIcons'], $t['featureIcons']);
        ['light' => $light] = Theme::tokens($t);
        $this->assertGreaterThanOrEqual(4.5, Theme::contrast($light['--primary'], '#ffffff'));

        $this->getJson('/api/kit/config')->assertOk()
            ->assertPath('theme.key', 'my-brand')->assertPath('theme.name', 'Bright Dental')->assertPath('appName', 'Bright Dental')
            ->assertPath('theme.colors.primary', '#0ea5e9')->assertPath('theme.colors.dark', '#064a69')->assertPath('theme.logo', 'https://example.com/bright.svg')
            ->assertPath('theme.photoUrl', 'http://localhost:8000/'.$corporate['photo'])
            ->assertPath('brand.name', 'Bright Dental')->assertPath('brand.colors.accent', '#f59e0b');
        $this->get('/')->assertOk()->assertSee('<img src="https://example.com/bright.svg"')->assertSee('<title>Bright Dental</title>');
    }

    public function test_my_brand_env_wins_over_kit_config_brand_which_wins_over_corporate(): void
    {
        $this->writeKitConfig(['theme' => 'my-brand', 'useCase' => 'telehealth', 'brand' => [
            'name' => 'Config Co', 'logo' => 'https://example.com/config.png', 'colors' => ['primary' => '#111827', 'accent' => '#22c55e', 'dark' => '#030712'],
            'texts' => ['text1' => 'From the config', 'text2' => ''],
        ]]);
        $corporate = self::corporate();
        $t = Kit::theme();
        $this->assertSame('Config Co', $t['name']);
        $this->assertSame(['#111827', '#22c55e', '#030712'], [$t['colors']['primary'], $t['colors']['accent'], $t['colors']['dark']]);
        $this->assertSame($corporate['colors']['primary_hover'], $t['colors']['primary_hover']);
        $this->assertSame('From the config', $t['texts']['text1']);
        $this->assertSame($corporate['texts']['text2'], $t['texts']['text2']);
        $this->assertSame('https://example.com/config.png', $t['logo']);

        // Only six-digit hex colours and https logos count from .env; an empty name leaves the config's.
        $this->env(['KIT_BRAND_NAME' => '', 'KIT_BRAND_PRIMARY' => '#abc', 'KIT_BRAND_ACCENT' => '#7c3aed', 'KIT_BRAND_LOGO_URL' => 'http://insecure.example.com/l.png']);
        $t = Kit::theme();
        $this->assertSame('Config Co', $t['name']);
        $this->assertSame('#111827', $t['colors']['primary']);
        $this->assertSame('#030712', $t['colors']['dark']);
        $this->assertSame('#7c3aed', $t['colors']['accent']);
        $this->assertSame('https://example.com/config.png', $t['logo']);

        // A KIT_BRAND_PRIMARY sets all the colours (the config's dark no longer applies).
        $this->env(['KIT_BRAND_PRIMARY' => '#7C3AED', 'KIT_BRAND_ACCENT' => 'not-a-colour']);
        $t = Kit::theme();
        $this->assertSame(['primary' => '#7c3aed', 'primary_hover' => '#7c3aed', 'dark' => Kit::mixDark('#7c3aed'), 'accent' => '#22c55e', 'on_primary' => '#ffffff'], $t['colors']);
        $this->assertSame('#381a6b', Kit::mixDark('#7c3aed'));
        $this->assertSame('Config Co', Kit::appName());
        $this->env(['KIT_BRAND_NAME' => 'Env Co']);
        $this->assertSame('Env Co', Kit::appName());
    }

    public function test_my_brand_without_any_brand_is_the_corporate_look(): void
    {
        $this->theme('my-brand');
        $corporate = self::corporate();
        $t = Kit::theme();
        $this->assertSame('my-brand', $t['key']);
        $this->assertSame($corporate['name'], $t['name']);
        $this->assertSame($corporate['colors'], $t['colors']);
        $this->assertNull($t['logo']);
    }

    public function test_settings_come_from_wp_config_constants_then_the_environment(): void
    {
        Settings::reset(); // no test values: only what WordPress and the process have
        putenv('KIT_TEST_ONLY_A=from the environment');
        putenv('KIT_TEST_ONLY_B=from the environment');
        if (! defined('KIT_TEST_ONLY_B')) {
            define('KIT_TEST_ONLY_B', ' from wp-config.php ');
        }
        try {
            $this->assertSame('from the environment', Settings::get('KIT_TEST_ONLY_A'));
            $this->assertSame('from wp-config.php', Settings::get('KIT_TEST_ONLY_B')); // the constant wins, trimmed
            $this->assertSame('', Settings::get('KIT_TEST_ONLY_NOT_SET'));
        } finally {
            putenv('KIT_TEST_ONLY_A');
            putenv('KIT_TEST_ONLY_B');
        }
    }

    public function test_a_kit_theme_constant_in_wp_config_picks_the_theme(): void
    {
        Settings::reset();
        putenv('KIT_THEME');
        if (! defined('KIT_THEME')) {
            define('KIT_THEME', 'legal');
        }
        $this->assertSame('legal', Kit::theme()['key']);
        $this->getJson('/api/kit/config')->assertOk()->assertPath('theme.key', 'legal');
    }

    public function test_pages_carry_the_theme_css_variables_for_light_and_dark(): void
    {
        $tokens = Theme::tokens(Kit::theme());
        $this->get('/')->assertOk()
            ->assertSee(':root{--primary:'.$tokens['light']['--primary'])
            ->assertSee(':root[data-scheme="dark"]{--primary:')
            ->assertSee('--bg:'.$tokens['dark']['--bg'])
            ->assertSee('prefers-color-scheme: dark');
    }
}
