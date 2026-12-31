<?php

namespace App\Console\Commands;

use App\Support\Kit;
use Illuminate\Console\Command;
use Throwable;

/**
 * php artisan kit:setup: everything the kit needs before php artisan serve. Safe to run again (Docker runs it on
 * every start): it only adds what is missing.
 */
class KitSetup extends Command
{
    protected $signature = 'kit:setup';

    protected $description = 'Prepare the kit: .env, app key, storage folders, SQLite database, tables and demo data';

    public function handle(): int
    {
        $env = $this->laravel->environmentFilePath();
        if (! is_file($env)) {
            copy(base_path('.env.example'), $env);
            $this->components->info('Created '.basename($env).' from .env.example.');
        }

        // Laravel's own folders (a kit may come without the empty ones): cache, sessions, compiled views, logs.
        foreach (['framework/cache/data', 'framework/sessions', 'framework/views', 'logs'] as $dir) {
            if (! is_dir(storage_path($dir))) {
                mkdir(storage_path($dir), 0775, true);
            }
        }
        if (! is_dir(base_path('bootstrap/cache'))) {
            mkdir(base_path('bootstrap/cache'), 0775, true);
        }

        if (! config('app.key')) {
            $this->call('key:generate', ['--force' => true]);
        }

        $connection = config('database.default');
        $database = config("database.connections.$connection.database");
        if (config("database.connections.$connection.driver") === 'sqlite' && $database !== ':memory:' && ! is_file($database)) {
            if (! is_dir(dirname($database))) {
                mkdir(dirname($database), 0775, true);
            }
            touch($database);
            $this->components->info('Created the SQLite database '.str_replace(base_path().DIRECTORY_SEPARATOR, '', $database).'.');
        }

        $this->call('migrate', ['--force' => true]);
        $this->call('db:seed', ['--force' => true]);

        try {
            $hint = Kit::mode() === 'demo' ? ' (host code: '.Kit::hostCode().')' : (Kit::hostCode() === '' ? ' (set HOST_ACCESS_CODE to open the host dashboard)' : '');
            $this->components->twoColumnDetail('Mode', Kit::mode() === 'demo' ? 'demo: sample data and a 10-minute test meeting' : 'live: meetings on your Meet Hour account');
            $this->components->twoColumnDetail('Theme', Kit::theme()['name'].' ('.Kit::theme()['key'].')');
            $this->components->twoColumnDetail('Use case', Kit::useCase()['name'].' ('.Kit::useCase()['key'].')');
            $this->components->twoColumnDetail('Host dashboard', '/host'.$hint);
        } catch (Throwable $e) {
            $this->components->warn($e->getMessage());
        }
        // The Vue pages are built by Vite (the Docker image builds them); without a build, the pages cannot load.
        if (! is_file(public_path('build/manifest.json')) && ! is_file(public_path('hot'))) {
            $this->components->warn('The pages are not built yet: run npm install && npm run build (or npm run dev while you work on them).');
        }
        $this->components->info('Ready. Start it with: php artisan serve');

        return self::SUCCESS;
    }
}
