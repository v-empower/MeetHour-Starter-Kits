<?php

// Compiled Blade views. Kits made by scripts/create-kit.mjs may come without the empty storage/framework/views folder;
// the path is used as it is (not realpath'd), and Blade creates the folder on first use.

return [

    'paths' => [resource_path('views')],

    'compiled' => env('VIEW_COMPILED_PATH', storage_path('framework/views')),

];
