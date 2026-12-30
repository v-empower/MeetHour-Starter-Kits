<?php

namespace Tests\Feature;

use App\Support\Kit;
use Tests\TestCase;

/** Every theme (the 22 dashboard themes and My brand) with every use case (18): the home page and GET /api/kit/config. */
class ThemeUseCaseMatrixTest extends TestCase
{
    public function test_every_theme_with_every_use_case_renders_the_home_page_and_the_config(): void
    {
        $catalog = Kit::catalog();
        $themes = [...array_column($catalog['themes'], 'key'), 'my-brand'];
        $useCases = array_keys($catalog['useCases']);
        $this->assertCount(23, $themes);
        $this->assertCount(18, $useCases);
        config(['kit.brand.name' => 'Bright Dental', 'kit.brand.primary' => '#0ea5e9']);

        $checked = 0;
        foreach ($themes as $themeKey) {
            foreach ($useCases as $useCaseKey) {
                $this->theme($themeKey);
                $this->useCase($useCaseKey);
                $t = Kit::theme();
                $u = Kit::useCase();
                $what = "$themeKey × $useCaseKey";

                $home = $this->get('/');
                $this->assertSame(200, $home->status(), $what);
                $home->assertSee(e($t['texts']['text1']), false)->assertSee(e(Kit::fill($u['copy']['cta'])), false)
                    ->assertSee('<title>'.e(Kit::appName()).'</title>', false);
                if (Kit::products()) {
                    $home->assertSee('data-shop', false);
                }

                $config = $this->getJson('/api/kit/config');
                $this->assertSame(200, $config->status(), $what);
                $this->assertSame($themeKey, $config->json('theme.key'), $what);
                $this->assertSame($useCaseKey, $config->json('useCase.key'), $what);
                $this->assertNotEmpty($config->json('theme.texts.text1'), $what);
                $this->assertSame(empty($u['payment']) ? null : $u['payment']['mode'], $config->json('payments.mode'), $what);
                $checked++;
            }
        }
        $this->assertSame(23 * 18, $checked);
    }
}
