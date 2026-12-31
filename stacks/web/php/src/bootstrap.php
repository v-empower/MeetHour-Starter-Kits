<?php

declare(strict_types=1);

// Loads the kit's classes (src/, namespace App\), the template helpers and the settings (.env files). Running the app
// needs no framework and no Composer; Composer only brings PHPUnit for the tests.

spl_autoload_register(static function (string $class): void {
    if (str_starts_with($class, 'App\\')) {
        $file = __DIR__.'/'.str_replace('\\', '/', substr($class, 4)).'.php';
        if (is_file($file)) {
            require $file;
        }
    }
});

require_once __DIR__.'/helpers.php';

App\Kit::$base = dirname(__DIR__);
App\Env::boot(App\Kit::$base);
