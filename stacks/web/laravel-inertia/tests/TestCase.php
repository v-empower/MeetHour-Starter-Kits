<?php

namespace Tests;

use App\Support\Kit;
use App\Support\KitService;
use App\Support\MeetHour;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;

/**
 * Every test starts in demo mode with the clinic theme and the telehealth use case, an empty in-memory database and
 * no real HTTP (Meet Hour answers are faked per test). Pages render without the Vite build (the Vue pages are tested
 * with Vitest, tests/js); their props are checked here with Inertia's assertions.
 */
abstract class TestCase extends BaseTestCase
{
    use RefreshDatabase;

    protected string $kitConfigPath;

    protected function setUp(): void
    {
        parent::setUp();
        if (! is_file(base_path('kit/catalog.json'))) {
            $this->markTestSkipped('kit/catalog.json is missing: in the starter kits repository run node scripts/create-kit.mjs --in-place');
        }
        $this->kitConfigPath = storage_path('framework/testing/kit.config.'.getmypid().'.json');
        @mkdir(dirname($this->kitConfigPath), 0775, true);
        $this->writeKitConfig(['theme' => 'clinic', 'useCase' => 'telehealth']);
        config([
            'kit.theme' => null, 'kit.use_case' => null, 'kit.app_name' => null, 'kit.timezone' => 'UTC', 'kit.join_early_minutes' => 10,
            'kit.public_url' => 'http://kit.test', 'kit.host_access_code' => null,
            'kit.brand' => ['name' => null, 'primary' => null, 'accent' => null, 'logo_url' => null],
            'kit.meethour' => [
                'client_id' => '', 'client_secret' => '', 'username' => '', 'password' => '', 'api_key' => '', 'webhook_secret' => '',
                'api_base' => 'https://api.meethour.test', 'conference_domain' => 'meethour.io', 'sdk_release' => 'v2.4.6',
                'demo_token_url' => 'https://api.meethour.test/api/v1.2/starter-kits/demo/token',
            ],
            'kit.config_path' => $this->kitConfigPath,
        ]);
        Kit::flush();
        Http::preventStrayRequests();
        $this->withoutVite();
    }

    protected function tearDown(): void
    {
        @unlink($this->kitConfigPath);
        Kit::flush();
        parent::tearDown();
    }

    /** Write the kit's kit.config.json (theme, useCase, brand, conference ...). */
    protected function writeKitConfig(array $config): void
    {
        file_put_contents($this->kitConfigPath, json_encode($config, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
        Kit::flush();
    }

    protected function useCase(string $key): void
    {
        config(['kit.use_case' => $key]);
    }

    protected function theme(string $key): void
    {
        config(['kit.theme' => $key]);
    }

    protected function liveMode(): void
    {
        config(['kit.meethour.client_id' => 'id', 'kit.meethour.client_secret' => 's', 'kit.meethour.username' => 'u', 'kit.meethour.password' => 'p',
            'kit.meethour.api_key' => 'live-api-key', 'kit.host_access_code' => 'live-code']);
    }

    protected function kit(): KitService
    {
        return app(KitService::class);
    }

    protected function signHost(): array
    {
        return ['X-Host-Code' => Kit::hostCode()];
    }

    /** The portal's demo token answer: the meeting asked for (or a new one), a 10-minute expiry. */
    protected function fakeDemo(array $extra = []): void
    {
        Http::fake(array_merge([
            'api.meethour.test/api/v1.2/starter-kits/demo/token' => function (Request $r) {
                $body = $r->data();

                return Http::response([
                    'success' => true, 'meeting_id' => $body['meeting_id'] ?? 'MH26123099', 'passcode' => 'pass1234', 'jwt' => 'jwt-'.$body['role'],
                    'domain' => 'meethour.io', 'api_key' => 'key', 'starts_at' => now()->toIso8601ZuluString(), 'expires_at' => now()->addMinutes(10)->toIso8601ZuluString(),
                ]);
            },
        ], $extra));
    }

    /** Meet Hour API answers for live mode. */
    protected function fakeLive(array $extra = []): void
    {
        Http::fake(array_merge([
            'api.meethour.test/oauth/token' => Http::response(['access_token' => 'at', 'expires_in' => 3600]),
            'api.meethour.test/api/v1.2/meeting/schedulemeeting' => Http::response(['success' => true, 'data' => ['meeting_id' => 'MHR1', 'passcode' => 'pw']]),
            'api.meethour.test/api/v1.2/getjwt' => Http::response(['success' => true, 'jwt' => 'live-jwt']),
        ], $extra));
    }

    /** The JSON body of the last request sent to a URL containing $part. */
    protected function sent(string $part): ?array
    {
        $found = null;
        foreach (Http::recorded() as [$request]) {
            if (str_contains($request->url(), $part)) {
                $found = json_decode($request->body(), true);
            }
        }

        return $found;
    }

    /** The next weekday (tomorrow, or Monday after a Friday or weekend), as YYYY-MM-DD. */
    protected function nextWeekday(): string
    {
        $d = now('UTC')->addDay();
        while ($d->isWeekend()) {
            $d = $d->addDay();
        }

        return $d->format('Y-m-d');
    }

    protected function firstFreeSlot(): string
    {
        return collect($this->kit()->slots($this->nextWeekday())['slots'])->firstWhere('available', true)['startsAt'];
    }

    protected function signature(string $body, string $secret = 'demo-secret'): string
    {
        return MeetHour::sign($body, $secret);
    }
}
