<?php

declare(strict_types=1);

namespace App\Tests;

use App\Kit\KitEnv;
use App\Kit\Kit;
use App\Kit\Theme;

/** Themes (the 22 dashboard themes and My brand), the colour maths, the use case choice and the .env files. */
final class ThemeTest extends KitTestCase
{
    private function corporate(): array
    {
        foreach ($this->config()->catalog()['themes'] as $t) {
            if ($t['key'] === 'corporate') {
                return $t;
            }
        }
        $this->fail('no corporate theme');
    }

    public function test_reads_all_22_dashboard_themes(): void
    {
        $this->assertCount(22, $this->config()->catalog()['themes']);
        $this->assertSame('clinic', $this->config()->theme()['key']);
    }

    public function test_keeps_buttons_and_text_readable_in_every_theme_light_and_dark(): void
    {
        foreach ($this->config()->catalog()['themes'] as $t) {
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
        foreach ($this->config()->catalog()['themes'] as $t) {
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
        $this->assertSame('legal', $this->config()->theme()['key']);
        $this->theme('no-such-theme');
        $this->assertSame('clinic', $this->config()->theme()['key']);
    }

    public function test_use_case_comes_from_kit_use_case_then_kit_config_then_the_theme_default(): void
    {
        $this->writeKitConfig(['theme' => 'education']);
        $this->assertSame('classroom', $this->config()->useCase()['key']);
        $this->writeKitConfig(['theme' => 'education', 'useCase' => 'webinar']);
        $this->assertSame('webinar', $this->config()->useCase()['key']);
        $this->useCase('booking');
        $this->assertSame('booking', $this->config()->useCase()['key']);
        $this->useCase('no-such-use-case');
        $this->assertSame('telehealth', $this->config()->useCase()['key']);
    }

    public function test_my_brand_kits_use_the_brand_over_the_corporate_theme(): void
    {
        $this->writeKitConfig(['theme' => 'my-brand', 'useCase' => 'telehealth', 'brand' => [
            'name' => 'Acme Care', 'logo' => 'https://example.com/logo.png', 'colors' => ['primary' => '#7c3aed'],
            'texts' => ['text1' => 'Care from home', 'text2' => ''],
        ]]);
        $t = $this->config()->theme();
        $this->assertSame('my-brand', $t['key']);
        $this->assertSame('#7c3aed', $t['colors']['primary']);
        $this->assertNotEmpty($t['colors']['dark']);
        $this->assertSame('Care from home', $t['texts']['text1']);
        $this->assertNotSame('', $t['texts']['text2']);
        $this->assertSame('Acme Care', $this->config()->appName());
    }

    public function test_my_brand_from_the_environment_over_the_corporate_theme(): void
    {
        $this->theme('my-brand');
        $this->env(['KIT_BRAND_NAME' => 'Bright Dental', 'KIT_BRAND_PRIMARY' => ' #0EA5E9 ', 'KIT_BRAND_ACCENT' => '#f59e0b', 'KIT_BRAND_LOGO_URL' => 'https://example.com/bright.svg']);
        $corporate = $this->corporate();
        $t = $this->config()->theme();
        $this->assertSame('my-brand', $t['key']);
        $this->assertSame('Bright Dental', $t['name']);
        $this->assertSame('Bright Dental', $this->config()->appName());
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
        $corporate = $this->corporate();
        $t = $this->config()->theme();
        $this->assertSame('Config Co', $t['name']);
        $this->assertSame(['#111827', '#22c55e', '#030712'], [$t['colors']['primary'], $t['colors']['accent'], $t['colors']['dark']]);
        $this->assertSame($corporate['colors']['primary_hover'], $t['colors']['primary_hover']);
        $this->assertSame('From the config', $t['texts']['text1']);
        $this->assertSame($corporate['texts']['text2'], $t['texts']['text2']);
        $this->assertSame('https://example.com/config.png', $t['logo']);

        // Only six-digit hex colours and https logos count from .env; an empty name leaves the config's.
        $this->env(['KIT_BRAND_NAME' => '', 'KIT_BRAND_PRIMARY' => '#abc', 'KIT_BRAND_ACCENT' => '#7c3aed', 'KIT_BRAND_LOGO_URL' => 'http://insecure.example.com/l.png']);
        $t = $this->config()->theme();
        $this->assertSame('Config Co', $t['name']);
        $this->assertSame('#111827', $t['colors']['primary']);
        $this->assertSame('#030712', $t['colors']['dark']);
        $this->assertSame('#7c3aed', $t['colors']['accent']);
        $this->assertSame('https://example.com/config.png', $t['logo']);

        // A KIT_BRAND_PRIMARY sets all the colours (the config's dark no longer applies).
        $this->env(['KIT_BRAND_PRIMARY' => '#7C3AED', 'KIT_BRAND_ACCENT' => 'not-a-colour']);
        $t = $this->config()->theme();
        $this->assertSame(['primary' => '#7c3aed', 'primary_hover' => '#7c3aed', 'dark' => Kit::mixDark('#7c3aed'), 'accent' => '#22c55e', 'on_primary' => '#ffffff'], $t['colors']);
        $this->assertSame('#381a6b', Kit::mixDark('#7c3aed'));
        $this->assertSame('Config Co', $this->config()->appName());
        $this->env(['KIT_BRAND_NAME' => 'Env Co']);
        $this->assertSame('Env Co', $this->config()->appName());
    }

    public function test_my_brand_without_any_brand_is_the_corporate_look(): void
    {
        $this->theme('my-brand');
        $corporate = $this->corporate();
        $t = $this->config()->theme();
        $this->assertSame('my-brand', $t['key']);
        $this->assertSame($corporate['name'], $t['name']);
        $this->assertSame($corporate['colors'], $t['colors']);
        $this->assertNull($t['logo']);
    }

    public function test_env_files_are_read_like_docker_compose_reads_them(): void
    {
        $parsed = KitEnv::parse(implode("\n", [
            '# The look', 'KIT_THEME=my-brand', 'KIT_BRAND_NAME=Bright Dental', 'KIT_BRAND_PRIMARY=#0ea5e9', 'KIT_BRAND_ACCENT="#f59e0b"',
            "KIT_BRAND_LOGO_URL='https://example.com/l.svg'", 'KIT_USE_CASE=', 'HOST_ACCESS_CODE=abc # the host code', 'export KIT_TIMEZONE=Europe/Berlin',
            'not a setting', '  ', 'KIT_JOIN_EARLY_MINUTES = 15',
        ]));
        $this->assertSame([
            'KIT_THEME' => 'my-brand', 'KIT_BRAND_NAME' => 'Bright Dental', 'KIT_BRAND_PRIMARY' => '#0ea5e9', 'KIT_BRAND_ACCENT' => '#f59e0b',
            'KIT_BRAND_LOGO_URL' => 'https://example.com/l.svg', 'KIT_USE_CASE' => '', 'HOST_ACCESS_CODE' => 'abc', 'KIT_TIMEZONE' => 'Europe/Berlin',
            'KIT_JOIN_EARLY_MINUTES' => '15',
        ], $parsed);
    }

    public function test_the_process_environment_wins_over_the_env_files(): void
    {
        $dir = sys_get_temp_dir().'/kit-env-'.getmypid().'-'.bin2hex(random_bytes(3));
        mkdir($dir.'/web', 0775, true);
        file_put_contents($dir.'/docker-compose.yml', "services: {}\n");
        file_put_contents($dir.'/.env', "KIT_TEST_ONLY_A=from the kit folder\nKIT_TEST_ONLY_B=kit folder\nPATH=/not/this\n");
        file_put_contents($dir.'/web/.env', "KIT_TEST_ONLY_B=web folder\n");
        try {
            $env = new KitEnv($dir.'/web');
            $this->assertSame('from the kit folder', $env->get('KIT_TEST_ONLY_A'));
            $this->assertSame('web folder', $env->get('KIT_TEST_ONLY_B')); // the app's own .env first
            $this->assertNotSame('/not/this', $env->get('PATH')); // what is set already wins
            $this->assertSame('', $env->get('KIT_TEST_ONLY_NOT_SET'));
        } finally {
            array_map('unlink', [$dir.'/web/.env', $dir.'/.env', $dir.'/docker-compose.yml']);
            rmdir($dir.'/web');
            rmdir($dir);
        }
    }

    public function test_pages_carry_the_theme_css_variables_for_light_and_dark(): void
    {
        $tokens = Theme::tokens($this->config()->theme());
        $this->get('/')->assertOk()
            ->assertSee(':root{--primary:'.$tokens['light']['--primary'])
            ->assertSee(':root[data-scheme="dark"]{--primary:')
            ->assertSee('--bg:'.$tokens['dark']['--bg'])
            ->assertSee('prefers-color-scheme: dark');
    }
}
