<?php

// Front controller: every request that is not a file in public/ comes here.
//   php -S 0.0.0.0:8000 -t public          (PHP's built-in server serves public/ files itself and sends the rest here)
// With nginx + PHP-FPM, use try_files $uri /index.php$is_args$args; settings come from the environment and .env files
// (see src/Kit/KitEnv.php), so Symfony's own .env loading is turned off (composer.json › extra.runtime).

use App\Kernel;

require_once dirname(__DIR__).'/vendor/autoload_runtime.php';

return function (array $context) {
    return new Kernel($context['APP_ENV'], (bool) $context['APP_DEBUG']);
};
