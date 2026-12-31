<?php

namespace App\Http\Middleware;

use Inertia\Middleware;

/**
 * Inertia for the kit's pages (routes/web.php): the root view resources/views/app.blade.php, and the asset version
 * (the Vite manifest's hash: after a new build, open pages load again). The props every page shares ("kit": brand,
 * links, mode, words and time zone) are set in app/Providers/AppServiceProvider.php, so the "not found" page gets
 * them too.
 */
class HandleInertiaRequests extends Middleware
{
    protected $rootView = 'app';
}
