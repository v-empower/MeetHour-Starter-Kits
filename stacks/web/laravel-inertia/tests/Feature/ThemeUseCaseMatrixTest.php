<?php

namespace Tests\Feature;

use App\Support\Kit;
use Tests\TestCase;

/**
 * Every theme (the 22 dashboard themes and My brand) with every use case (18): the home page (its Vue page and props,
 * the tab title, the theme's text in the page) and GET /api/kit/config. tests/js/matrix.test.js renders the Vue pages
 * for the same 414 combinations.
 */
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
                $home->assertSee($t['texts']['text1'])->assertSee('<title>'.e(Kit::appName()).'</title>', false);
                $page = $home->inertiaPage();
                $this->assertSame('Home', $page['component'], $what);
                $this->assertSame($themeKey, $page['props']['theme']['key'], $what);
                $this->assertSame($useCaseKey, $page['props']['useCase']['key'], $what);
                $this->assertSame($t['texts']['text1'], $page['props']['theme']['texts']['text1'], $what);
                $this->assertSame($u['copy']['cta'], $page['props']['useCase']['copy']['cta'], $what);
                $this->assertSame(Kit::appName(), $page['props']['kit']['appName'], $what);
                $this->assertSame(! empty($u['whiteLabel']), $page['props']['kit']['whiteLabel'], $what);
                $this->assertSame((bool) Kit::products(), $page['props']['shop'] !== null, $what);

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
