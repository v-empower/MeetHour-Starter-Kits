<?php

declare(strict_types=1);

namespace App\Tests;


/**
 * Every theme (the 22 dashboard themes and My brand) with every use case (18), 414 kits: the home page, the booking
 * page, the host dashboard and GET /api/kit/config render with that theme's texts and that use case's flow.
 */
final class ThemeUseCaseMatrixTest extends KitTestCase
{
    public function test_every_theme_with_every_use_case_renders_the_pages_and_the_config(): void
    {
        $catalog = $this->config()->catalog();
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
                $t = $this->config()->theme();
                $u = $this->config()->useCase();
                $what = "$themeKey × $useCaseKey";

                $home = $this->get('/');
                $this->assertSame(200, $home->status(), $what);
                $this->assertStringContainsString(self::e($t['texts']['text1']), $home->body(), $what);
                $this->assertStringContainsString(self::e($this->config()->fill($u['copy']['cta'])), $home->body(), $what);
                $this->assertStringContainsString('<title>'.self::e($this->config()->appName()).'</title>', $home->body(), $what);
                $this->assertSame((bool) $this->config()->products(), str_contains($home->body(), 'data-shop'), $what);
                $this->assertSame(empty($u['whiteLabel']), str_contains($home->body(), 'Video meetings by'), $what);

                $book = $this->get('/book');
                $this->assertSame(200, $book->status(), $what);
                $this->assertStringContainsString('"flow":"'.$u['flow'].'"', $book->body(), $what);

                $host = $this->get('/host');
                $this->assertSame(200, $host->status(), $what);
                $this->assertStringContainsString('"observer":'.(empty($u['observer']) ? 'null' : '{'), $host->body(), $what);

                $config = $this->getJson('/api/kit/config');
                $this->assertSame(200, $config->status(), $what);
                $this->assertSame($themeKey, $config->json('theme.key'), $what);
                $this->assertSame($useCaseKey, $config->json('useCase.key'), $what);
                $this->assertNotEmpty($config->json('theme.texts.text1'), $what);
                $this->assertSame(empty($u['payment']) ? null : $u['payment']['mode'], $config->json('payments.mode'), $what);
                $this->assertFileExists($this->config()->base().'/public/'.$config->json('theme.photo'), $what);
                $checked++;
            }
        }
        $this->assertSame(23 * 18, $checked);
    }
}
