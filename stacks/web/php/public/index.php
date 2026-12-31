<?php

declare(strict_types=1);

// Front controller: every request that is not a file in public/ comes here.
//   php -S 0.0.0.0:8000 -t public public/index.php      (PHP's built-in server; this file is also its router)
// With Apache, public/.htaccess sends requests here; with nginx + PHP-FPM, use try_files $uri /index.php?$query_string.

if (PHP_SAPI === 'cli-server') {
    // The built-in server serves the files in public/ (css, js, theme photos) itself.
    $root = (string) realpath(__DIR__);
    $file = realpath($root.rawurldecode((string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH)));
    if ($file !== false && str_starts_with($file, $root.DIRECTORY_SEPARATOR) && is_file($file) && ! str_ends_with($file, '.php')) {
        return false;
    }
}

require dirname(__DIR__).'/src/bootstrap.php';

App\App::handle(App\Http\Request::fromGlobals())->send();
