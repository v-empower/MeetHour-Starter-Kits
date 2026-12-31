<?php

// The kit's pages keep no server session (the kit API is stateless JSON; the host is signed in with the kit_host
// cookie). Laravel's session stays available for your own forms, in files, and never in the kit's "sessions" table
// (that one holds the kit's meetings).

return [

    'driver' => env('SESSION_DRIVER', 'file'),

    'table' => env('SESSION_TABLE', 'laravel_sessions'),

    'cookie' => env('SESSION_COOKIE', 'meethour_kit_session'),

];
