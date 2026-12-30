<?php

namespace App\Providers;

use App\Support\Kit;
use App\Support\MeetHour;
use App\Support\Theme;
use Illuminate\Support\Facades\View;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->singleton(MeetHour::class);
    }

    public function boot(): void
    {
        // The page frame (resources/views/layout.blade.php): brand, links, theme colours (light and dark).
        View::composer('layout', function ($view) {
            $theme = Kit::theme();
            $u = Kit::useCase();
            $view->with([
                'appName' => Kit::appName(),
                'kitTheme' => $theme,
                'kitUseCase' => $u,
                'mode' => Kit::mode(),
                'themeCss' => Theme::css($theme),
                'description' => ($theme['texts']['text2'] ?? '') ?: $theme['summary'],
                'bookLink' => in_array('book', $u['pages'], true) || $u['flow'] === 'queue',
                'bookLabel' => Kit::fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title']),
            ]);
        });
    }
}
