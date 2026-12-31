<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests every theme with every use case.
 *
 * Every theme (the 22 dashboard themes and My brand) with every use case (18), 414 kits: the home page, the booking
 * page, the host dashboard and GET /api/kit/config render with that theme's texts and that use case's flow.
 */
#[Group('meethour_kit')]
#[RunTestsInSeparateProcesses]
final class ThemeUseCaseMatrixTest extends KitKernelTestBase {

  /**
   * Every theme with every use case renders the pages and the config.
   */
  public function testEveryThemeWithEveryUseCaseRendersThePagesAndTheConfig(): void {
    $catalog = $this->kitConfig()->catalog();
    $themes = [...array_column($catalog['themes'], 'key'), 'my-brand'];
    $useCases = array_keys($catalog['useCases']);
    $this->assertCount(23, $themes);
    $this->assertCount(18, $useCases);
    $this->env(['KIT_BRAND_NAME' => 'Bright Dental', 'KIT_BRAND_PRIMARY' => '#0ea5e9']);

    $checked = 0;
    foreach ($themes as $themeKey) {
      foreach ($useCases as $useCaseKey) {
        $this->theme($themeKey);
        $this->useCase($useCaseKey);
        $t = $this->kitConfig()->theme();
        $u = $this->kitConfig()->useCase();
        $what = "$themeKey × $useCaseKey";

        $home = $this->get('/');
        $this->assertSame(200, $home->status(), $what);
        $this->assertStringContainsString(self::e($t['texts']['text1']), $home->body(), $what);
        $this->assertStringContainsString(self::e($this->kitConfig()->fill($u['copy']['cta'])), $home->body(), $what);
        $this->assertStringContainsString('<title>' . self::e($this->kitConfig()->appName()) . '</title>', $home->body(), $what);
        $this->assertSame((bool) $this->kitConfig()->products(), str_contains($home->body(), 'data-shop'), $what);
        $this->assertSame(empty($u['whiteLabel']), str_contains($home->body(), 'Video meetings by'), $what);

        $book = $this->get('/book');
        $this->assertSame(200, $book->status(), $what);
        $this->assertStringContainsString('"flow":"' . $u['flow'] . '"', $book->body(), $what);

        $host = $this->get('/host');
        $this->assertSame(200, $host->status(), $what);
        $this->assertStringContainsString('"observer":' . (empty($u['observer']) ? 'null' : '{'), $host->body(), $what);

        $config = $this->getJson('/api/kit/config');
        $this->assertSame(200, $config->status(), $what);
        $this->assertSame($themeKey, $config->json('theme.key'), $what);
        $this->assertSame($useCaseKey, $config->json('useCase.key'), $what);
        $this->assertNotEmpty($config->json('theme.texts.text1'), $what);
        $this->assertSame(empty($u['payment']) ? NULL : $u['payment']['mode'], $config->json('payments.mode'), $what);
        $this->assertFileExists($this->kitConfig()->base() . '/' . $config->json('theme.photo'), $what);
        $checked++;
      }
    }
    $this->assertSame(23 * 18, $checked);
  }

}
