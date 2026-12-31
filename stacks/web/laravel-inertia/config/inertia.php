<?php

// Inertia (the Vue pages). Only what the kit sets; see vendor/inertiajs/inertia-laravel/config/inertia.php for the rest.

return [

    // The pages render in the browser (no Node server next to PHP). Turn this on if you add server-side rendering.
    'ssr' => [
        'enabled' => (bool) env('INERTIA_SSR_ENABLED', false),
        'url' => env('INERTIA_SSR_URL', 'http://127.0.0.1:13714'),
    ],

    // Where the Vue pages are: the tests check that every page a controller renders exists.
    'pages' => [
        'ensure_pages_exist' => false,
        'paths' => [resource_path('js/pages')],
        'extensions' => ['vue', 'js'],
    ],

    'testing' => [
        'ensure_pages_exist' => true,
    ],

    'history' => [
        'encrypt' => false,
    ],

    // Inertia's request recorder stays off unless you turn it on.
    'devtools' => [
        'enabled' => (bool) env('INERTIA_DEVTOOLS_ENABLED', false),
    ],

];
