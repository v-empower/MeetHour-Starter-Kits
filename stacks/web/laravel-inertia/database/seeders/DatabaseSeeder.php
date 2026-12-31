<?php

namespace Database\Seeders;

use App\Support\KitService;
use Illuminate\Database\Seeder;

/**
 * Sample data for demo mode, relative to now: a waiting guest and a later booking (one-to-one and queue kits), or a
 * timetable of three sessions with three bookings (class and webinar kits). Runs once (php artisan kit:setup); the
 * kit API also adds it on first use when the database was created another way.
 */
class DatabaseSeeder extends Seeder
{
    public function run(KitService $kit): void
    {
        $kit->ensureSeeded();
    }
}
