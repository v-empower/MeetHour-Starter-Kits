<?php

namespace App\Providers;

use App\Support\Icon;
use App\Support\Kit;
use App\Support\MeetHour;
use App\Support\Theme;
use Illuminate\Support\Facades\View;
use Illuminate\Support\ServiceProvider;
use Inertia\Inertia;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->singleton(MeetHour::class);
    }

    public function boot(): void
    {
        // What every page shares (resources/js/layouts/KitLayout.vue): the brand, the header links, the mode, the
        // words texts are filled with ({noun}, {host} ...) and the time zone. White-label kits name no video provider.
        Inertia::share('kit', function () {
            $theme = Kit::theme();
            $u = Kit::useCase();

            return [
                'appName' => Kit::appName(),
                'mode' => Kit::mode(),
                'logo' => $theme['logo'] ?? null,
                'icon' => Icon::svg($theme['icon'] ?? 'video', 20),
                'hostLabel' => $u['hostLabel'],
                'bookLink' => in_array('book', $u['pages'], true) || $u['flow'] === 'queue',
                'bookLabel' => Kit::fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title']),
                'whiteLabel' => ! empty($u['whiteLabel']),
                'vars' => Kit::vars(),
                'timezone' => Kit::timezone(),
                'year' => (int) date('Y'),
            ];
        });

        // The root view (resources/views/app.blade.php): the tab title, the description and the theme colours
        // (light and dark) as CSS variables, all rendered on the server so the first paint is already themed.
        View::composer('app', function ($view) {
            $theme = Kit::theme();
            $title = $view->getData()['page']['props']['title'] ?? null;
            $view->with([
                'pageTitle' => is_string($title) && $title !== '' ? $title.' · '.Kit::appName() : Kit::appName(),
                'description' => ($theme['texts']['text2'] ?? '') ?: $theme['summary'],
                'themeCss' => Theme::css($theme),
            ]);
        });
    }
}
