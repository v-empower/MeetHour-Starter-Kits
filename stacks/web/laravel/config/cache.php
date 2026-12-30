<?php

// Files by default (the Meet Hour access token is kept here until it expires); no cache table needed.

return [

    'default' => env('CACHE_STORE', 'file'),

    'prefix' => env('CACHE_PREFIX', 'meethour_kit_'),

];
