<?php

namespace Tests\Feature;

use App\Models\KitSession;
use App\Models\Setting;
use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

class SetupCommandTest extends TestCase
{
    public function test_kit_setup_creates_env_key_database_tables_and_demo_data_once(): void
    {
        $dir = storage_path('framework/testing/setup-'.getmypid());
        @mkdir($dir, 0775, true);
        @unlink("$dir/.env");
        $this->app->useEnvironmentPath($dir);
        config(['app.key' => '']);

        $this->assertSame(0, Artisan::call('kit:setup'));
        $this->assertFileExists("$dir/.env");
        $this->assertMatchesRegularExpression('/^APP_KEY=base64:.{40,}$/m', (string) file_get_contents("$dir/.env"));
        $this->assertNotEmpty(Setting::read('seeded'));
        $this->assertSame(2, KitSession::count());
        $this->assertStringContainsString('demo', Artisan::output());

        config(['app.key' => 'base64:'.base64_encode(random_bytes(32))]);
        $this->assertSame(0, Artisan::call('kit:setup')); // again: nothing new
        $this->assertSame(2, KitSession::count());

        @unlink("$dir/.env");
        @rmdir($dir);
    }
}
