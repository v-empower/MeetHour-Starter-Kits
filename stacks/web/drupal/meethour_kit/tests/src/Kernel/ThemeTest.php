<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use Drupal\Core\Site\Settings;
use Drupal\meethour_kit\Kit\Kit;
use Drupal\meethour_kit\Kit\KitEnv;
use Drupal\meethour_kit\Kit\Theme;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests the themes, My brand and the settings.
 *
 * Themes (the 22 dashboard themes and My brand), the colour maths, the use case choice and the settings
 * (environment, settings.php).
 */
#[Group('meethour_kit')]
#[RunTestsInSeparateProcesses]
final class ThemeTest extends KitKernelTestBase {

  /**
   * The corporate theme from the catalog.
   */
  private function corporate(): array {
    foreach ($this->kitConfig()->catalog()['themes'] as $t) {
      if ($t['key'] === 'corporate') {
        return $t;
      }
    }
    $this->fail('no corporate theme');
  }

  /**
   * Reads all 22 dashboard themes.
   */
  public function testReadsAll22DashboardThemes(): void {
    $this->assertCount(22, $this->kitConfig()->catalog()['themes']);
    $this->assertSame('clinic', $this->kitConfig()->theme()['key']);
  }

  /**
   * Keeps buttons and text readable in every theme light and dark.
   */
  public function testKeepsButtonsAndTextReadableInEveryThemeLightAndDark(): void {
    foreach ($this->kitConfig()->catalog()['themes'] as $t) {
      ['light' => $light, 'dark' => $dark] = Theme::tokens($t);
      $this->assertGreaterThanOrEqual(4.5, Theme::contrast($light['--primary'], $light['--on-primary']), $t['key']);
      $this->assertGreaterThanOrEqual(7, Theme::contrast($light['--text'], $light['--bg']), $t['key']);
      $this->assertGreaterThanOrEqual(7, Theme::contrast($dark['--text'], $dark['--bg']), $t['key']);
      $this->assertGreaterThanOrEqual(4.5, Theme::contrast($light['--band-text'], $light['--band-bg']), $t['key']);
      $this->assertGreaterThanOrEqual(4.5, Theme::contrast($light['--link'], $light['--bg']), $t['key']);
    }
  }

  /**
   * Computes the same tokens as the other kit stacks.
   */
  public function testComputesTheSameTokensAsTheOtherKitStacks(): void {
    // tests/fixtures/theme-tokens.json: the Next.js kit's lib/theme.ts output for the 22 themes.
    $expected = json_decode((string) file_get_contents(dirname(__DIR__, 2) . '/fixtures/theme-tokens.json'), TRUE);
    foreach ($this->kitConfig()->catalog()['themes'] as $t) {
      $this->assertSame($expected[$t['key']], Theme::tokens($t), $t['key']);
    }
  }

  /**
   * Colour maths.
   */
  public function testColourMaths(): void {
    $this->assertSame([255, 136, 0], Theme::hexToRgb('#f80'));
    $this->assertSame([0, 0, 0], Theme::hexToRgb('nothing'));
    $this->assertSame('#808080', Theme::mix('#000000', '#ffffff', 0.5));
    $this->assertEqualsWithDelta(21.0, Theme::contrast('#000000', '#ffffff'), 0.001);
    $this->assertGreaterThanOrEqual(4.5, Theme::contrast(Theme::readableOn('#ffcc00', '#ffffff'), '#ffffff'));
    $this->assertSame('#000000', Theme::safe('red;}</style>'));
  }

  /**
   * Kit theme overrides kit config and unknown keys fall back to clinic.
   */
  public function testKitThemeOverridesKitConfigAndUnknownKeysFallBackToClinic(): void {
    $this->theme('legal');
    $this->assertSame('legal', $this->kitConfig()->theme()['key']);
    $this->theme('no-such-theme');
    $this->assertSame('clinic', $this->kitConfig()->theme()['key']);
  }

  /**
   * Use case comes from kit use case then kit config then the theme default.
   */
  public function testUseCaseComesFromKitUseCaseThenKitConfigThenTheThemeDefault(): void {
    $this->writeKitConfig(['theme' => 'education']);
    $this->assertSame('classroom', $this->kitConfig()->useCase()['key']);
    $this->writeKitConfig(['theme' => 'education', 'useCase' => 'webinar']);
    $this->assertSame('webinar', $this->kitConfig()->useCase()['key']);
    $this->useCase('booking');
    $this->assertSame('booking', $this->kitConfig()->useCase()['key']);
    $this->useCase('no-such-use-case');
    $this->assertSame('telehealth', $this->kitConfig()->useCase()['key']);
  }

  /**
   * My brand kits use the brand over the corporate theme.
   */
  public function testMyBrandKitsUseTheBrandOverTheCorporateTheme(): void {
    $this->writeKitConfig(['theme' => 'my-brand', 'useCase' => 'telehealth', 'brand' => [
      'name' => 'Acme Care', 'logo' => 'https://example.com/logo.png', 'colors' => ['primary' => '#7c3aed'],
      'texts' => ['text1' => 'Care from home', 'text2' => ''],
    ]]);
    $t = $this->kitConfig()->theme();
    $this->assertSame('my-brand', $t['key']);
    $this->assertSame('#7c3aed', $t['colors']['primary']);
    $this->assertNotEmpty($t['colors']['dark']);
    $this->assertSame('Care from home', $t['texts']['text1']);
    $this->assertNotSame('', $t['texts']['text2']);
    $this->assertSame('Acme Care', $this->kitConfig()->appName());
  }

  /**
   * My brand from the environment over the corporate theme.
   */
  public function testMyBrandFromTheEnvironmentOverTheCorporateTheme(): void {
    $this->theme('my-brand');
    $this->env(['KIT_BRAND_NAME' => 'Bright Dental', 'KIT_BRAND_PRIMARY' => ' #0EA5E9 ', 'KIT_BRAND_ACCENT' => '#f59e0b', 'KIT_BRAND_LOGO_URL' => 'https://example.com/bright.svg']);
    $corporate = $this->corporate();
    $t = $this->kitConfig()->theme();
    $this->assertSame('my-brand', $t['key']);
    $this->assertSame('Bright Dental', $t['name']);
    $this->assertSame('Bright Dental', $this->kitConfig()->appName());
    // Dark = primary x 0.45 per channel: 0e a5 e9 -> 06 4a 69.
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
      ->assertPath('theme.photoUrl', 'http://localhost:8080/' . $corporate['photo'])
      ->assertPath('brand.name', 'Bright Dental')->assertPath('brand.colors.accent', '#f59e0b');
    $this->get('/')->assertOk()->assertSee('<img src="https://example.com/bright.svg"')->assertSee('<title>Bright Dental</title>');
  }

  /**
   * My brand env wins over kit config brand which wins over corporate.
   */
  public function testMyBrandEnvWinsOverKitConfigBrandWhichWinsOverCorporate(): void {
    $this->writeKitConfig(['theme' => 'my-brand', 'useCase' => 'telehealth', 'brand' => [
      'name' => 'Config Co', 'logo' => 'https://example.com/config.png', 'colors' => ['primary' => '#111827', 'accent' => '#22c55e', 'dark' => '#030712'],
      'texts' => ['text1' => 'From the config', 'text2' => ''],
    ]]);
    $corporate = $this->corporate();
    $t = $this->kitConfig()->theme();
    $this->assertSame('Config Co', $t['name']);
    $this->assertSame(['#111827', '#22c55e', '#030712'], [$t['colors']['primary'], $t['colors']['accent'], $t['colors']['dark']]);
    $this->assertSame($corporate['colors']['primary_hover'], $t['colors']['primary_hover']);
    $this->assertSame('From the config', $t['texts']['text1']);
    $this->assertSame($corporate['texts']['text2'], $t['texts']['text2']);
    $this->assertSame('https://example.com/config.png', $t['logo']);

    // Only six-digit hex colours and https logos count from .env; an empty name leaves the config's.
    $this->env(['KIT_BRAND_NAME' => '', 'KIT_BRAND_PRIMARY' => '#abc', 'KIT_BRAND_ACCENT' => '#7c3aed', 'KIT_BRAND_LOGO_URL' => 'http://insecure.example.com/l.png']);
    $t = $this->kitConfig()->theme();
    $this->assertSame('Config Co', $t['name']);
    $this->assertSame('#111827', $t['colors']['primary']);
    $this->assertSame('#030712', $t['colors']['dark']);
    $this->assertSame('#7c3aed', $t['colors']['accent']);
    $this->assertSame('https://example.com/config.png', $t['logo']);

    // A KIT_BRAND_PRIMARY sets all the colours (the config's dark no longer applies).
    $this->env(['KIT_BRAND_PRIMARY' => '#7C3AED', 'KIT_BRAND_ACCENT' => 'not-a-colour']);
    $t = $this->kitConfig()->theme();
    $this->assertSame(['primary' => '#7c3aed', 'primary_hover' => '#7c3aed', 'dark' => Kit::mixDark('#7c3aed'), 'accent' => '#22c55e', 'on_primary' => '#ffffff'], $t['colors']);
    $this->assertSame('#381a6b', Kit::mixDark('#7c3aed'));
    $this->assertSame('Config Co', $this->kitConfig()->appName());
    $this->env(['KIT_BRAND_NAME' => 'Env Co']);
    $this->assertSame('Env Co', $this->kitConfig()->appName());
  }

  /**
   * My brand without any brand is the corporate look.
   */
  public function testMyBrandWithoutAnyBrandIsTheCorporateLook(): void {
    $this->theme('my-brand');
    $corporate = $this->corporate();
    $t = $this->kitConfig()->theme();
    $this->assertSame('my-brand', $t['key']);
    $this->assertSame($corporate['name'], $t['name']);
    $this->assertSame($corporate['colors'], $t['colors']);
    $this->assertNull($t['logo']);
  }

  /**
   * Settings come from the environment, then settings.php.
   */
  public function testSettingsComeFromTheEnvironmentThenSettingsPhp(): void {
    // No test values: the real lookup.
    KitEnv::reset();
    $this->setSetting('meethour_kit', ['KIT_TEST_ONLY_A' => ' from settings.php ', 'PATH' => '/not/this', 'KIT_TEST_ONLY_ARRAY' => ['x']]);
    $env = new KitEnv(Settings::getInstance());
    $this->assertSame('from settings.php', $env->get('KIT_TEST_ONLY_A'));
    // The process environment wins.
    $this->assertNotSame('/not/this', $env->get('PATH'));
    $this->assertSame('', $env->get('KIT_TEST_ONLY_ARRAY'));
    $this->assertSame('', $env->get('KIT_TEST_ONLY_NOT_SET'));
    KitEnv::set(['KIT_TEST_ONLY_A' => 'test value']);
    $this->assertSame('test value', $env->get('KIT_TEST_ONLY_A'));
  }

  /**
   * Pages carry the theme CSS variables for light and dark.
   */
  public function testPagesCarryTheThemeCssVariablesForLightAndDark(): void {
    $tokens = Theme::tokens($this->kitConfig()->theme());
    $this->get('/')->assertOk()
      ->assertSee(':root{--primary:' . $tokens['light']['--primary'])
      ->assertSee(':root[data-scheme="dark"]{--primary:')
      ->assertSee('--bg:' . $tokens['dark']['--bg'])
      ->assertSee('prefers-color-scheme: dark');
  }

}
