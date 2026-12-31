<?php

// The kit keeps its data in one SQLite file (database/data/kit.sqlite, a Docker volume in docker-compose.yml).
// Swap it for your own database here: every table is created by database/migrations.
// Only the keys below differ from Laravel's defaults; the other connections are Laravel's own.

return [

    'default' => env('DB_CONNECTION', 'sqlite'),

    'connections' => [
        'sqlite' => [
            'driver' => 'sqlite',
            'url' => env('DB_URL'),
            'database' => env('DB_DATABASE') ?: database_path('data/kit.sqlite'),
            'prefix' => '',
            'foreign_key_constraints' => env('DB_FOREIGN_KEYS', true),
            // Several PHP workers share the file: wait for the write lock instead of failing, and take it at the
            // start of a transaction so "is this slot still free?" and the booking are one step.
            'busy_timeout' => 5000,
            'journal_mode' => null,
            'synchronous' => null,
            'transaction_mode' => 'IMMEDIATE',
        ],
    ],

];
