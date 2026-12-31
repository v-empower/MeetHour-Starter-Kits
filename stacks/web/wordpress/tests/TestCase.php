<?php

declare(strict_types=1);

namespace Tests;

use MeetHour\StarterKit\App;
use MeetHour\StarterKit\Settings;
use MeetHour\StarterKit\Http\Request;
use MeetHour\StarterKit\Kit;
use MeetHour\StarterKit\KitService;
use MeetHour\StarterKit\Log;
use MeetHour\StarterKit\MeetHour;
use MeetHour\StarterKit\Store;
use MeetHour\StarterKit\Time;
use PHPUnit\Framework\TestCase as BaseTestCase;

/**
 * Every test starts in demo mode with the clinic theme and the telehealth use case, an empty in-memory database and
 * no real HTTP (Meet Hour and Stripe answers are faked per test with $this->http). Requests go straight to
 * App::handle(), as Plugin::parse_request() sends them; no WordPress install or server needed (tests/wp-stubs.php).
 */
abstract class TestCase extends BaseTestCase
{
    protected FakeHttp $http;

    private string $kitConfigPath;

    protected function setUp(): void
    {
        parent::setUp();
        if (! is_file(Kit::$base.'/kit/catalog.json')) {
            $this->markTestSkipped('kit/catalog.json is missing: in the starter kits repository run node scripts/create-kit.mjs --in-place');
        }
        \WpStub::reset();
        Log::$quiet = true;
        Time::$frozen = null;
        Settings::reset();
        Settings::set([
            'KIT_THEME' => '', 'KIT_USE_CASE' => '', 'KIT_APP_NAME' => '', 'KIT_TIMEZONE' => 'UTC', 'KIT_JOIN_EARLY_MINUTES' => '10',
            'KIT_PUBLIC_URL' => 'http://localhost:8000', 'HOST_ACCESS_CODE' => '', 'KIT_PRICE' => '', 'KIT_CURRENCY' => '',
            'KIT_BRAND_NAME' => '', 'KIT_BRAND_PRIMARY' => '', 'KIT_BRAND_ACCENT' => '', 'KIT_BRAND_LOGO_URL' => '',
            'STRIPE_SECRET_KEY' => '', 'STRIPE_WEBHOOK_SECRET' => '',
            'MEETHOUR_CLIENT_ID' => '', 'MEETHOUR_CLIENT_SECRET' => '', 'MEETHOUR_USERNAME' => '', 'MEETHOUR_PASSWORD' => '',
            'MEETHOUR_API_KEY' => '', 'MEETHOUR_WEBHOOK_SECRET' => '', 'MEETHOUR_API_BASE' => 'https://api.meethour.io',
            'MEETHOUR_CONFERENCE_DOMAIN' => 'meethour.io', 'MEETHOUR_SDK_RELEASE' => 'v2.4.6',
            'MEETHOUR_DEMO_TOKEN_URL' => 'https://api.meethour.io/api/v1.2/starter-kits/demo/token',
        ]);
        $this->kitConfigPath = sys_get_temp_dir().'/kit.config.'.getmypid().'.'.bin2hex(random_bytes(3)).'.json';
        Kit::$configPath = $this->kitConfigPath;
        $this->writeKitConfig(['theme' => 'clinic', 'useCase' => 'telehealth']);
        Store::$path = ':memory:';
        Store::reset();
        $this->http = new FakeHttp();
        App::useHttp($this->http);
    }

    protected function tearDown(): void
    {
        @unlink($this->kitConfigPath);
        Kit::$configPath = null;
        Kit::flush();
        Store::reset();
        Store::$path = null;
        Settings::reset();
        Time::$frozen = null;
        App::useHttp(null);
        parent::tearDown();
    }

    // ---- Settings --------------------------------------------------------------------------------------------------

    /** Write the kit's kit.config.json (theme, useCase, brand, conference, products ...). */
    protected function writeKitConfig(array $config): void
    {
        file_put_contents($this->kitConfigPath, json_encode($config, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
        Kit::flush();
    }

    protected function env(array $values): void
    {
        Settings::set($values);
    }

    protected function useCase(string $key): void
    {
        Settings::set(['KIT_USE_CASE' => $key]);
    }

    protected function theme(string $key): void
    {
        Settings::set(['KIT_THEME' => $key]);
    }

    protected function liveMode(): void
    {
        Settings::set(['MEETHOUR_CLIENT_ID' => 'id', 'MEETHOUR_CLIENT_SECRET' => 's', 'MEETHOUR_USERNAME' => 'u', 'MEETHOUR_PASSWORD' => 'p',
            'MEETHOUR_API_KEY' => 'live-api-key', 'HOST_ACCESS_CODE' => 'live-code']);
    }

    protected function kit(): KitService
    {
        return App::service();
    }

    /** Move the kit's clock (milliseconds since the epoch). */
    protected function travelTo(int $ms): void
    {
        Time::$frozen = $ms;
    }

    // ---- Requests --------------------------------------------------------------------------------------------------

    /** A request to the app; $body: an array (sent as JSON) or a raw string. */
    protected function call(string $method, string $uri, array|string|null $body = null, array $headers = [], array $cookies = []): TestResponse
    {
        $path = (string) parse_url($uri, PHP_URL_PATH);
        parse_str((string) parse_url($uri, PHP_URL_QUERY), $query);
        $raw = is_array($body) ? (string) json_encode($body) : (string) $body;
        $headers = ['Host' => 'localhost:8000', 'Accept' => 'application/json', 'Content-Type' => 'application/json', ...$headers];
        $server = ['SERVER_PORT' => '8000', 'SERVER_NAME' => 'localhost', 'REMOTE_ADDR' => '127.0.0.1', 'REQUEST_METHOD' => $method];

        return new TestResponse(App::handle(new Request($method, $path, $query, $headers, $raw, $cookies, $server)));
    }

    protected function get(string $uri, array $headers = [], array $cookies = []): TestResponse
    {
        return $this->call('GET', $uri, null, ['Accept' => 'text/html', ...$headers], $cookies);
    }

    protected function getJson(string $uri, array $headers = [], array $cookies = []): TestResponse
    {
        return $this->call('GET', $uri, null, $headers, $cookies);
    }

    protected function postJson(string $uri, array|string $body = [], array $headers = [], array $cookies = []): TestResponse
    {
        return $this->call('POST', $uri, $body, $headers, $cookies);
    }

    protected function signHost(): array
    {
        return ['X-Host-Code' => Kit::hostCode()];
    }

    // ---- Fake answers ----------------------------------------------------------------------------------------------

    /**
     * The portal's demo token answer: the meeting asked for (or a new one), a 10-minute expiry, and a JWT shaped like
     * Meet Hour's (context.user.moderator) for the role asked: host → moderator, guest → participant.
     */
    protected function fakeDemo(): void
    {
        $this->http->on('api.meethour.io/api/v1.2/starter-kits/demo/token', function (array $r) {
            $body = json_decode((string) $r['body'], true);

            return [
                'success' => true, 'meeting_id' => $body['meeting_id'] ?? 'MH26123099', 'passcode' => 'pass1234',
                'jwt' => self::jwt(['context' => ['user' => ['name' => $body['name'], 'moderator' => $body['role'] === 'host']], 'role' => $body['role']]),
                'domain' => 'meethour.io', 'api_key' => 'key', 'starts_at' => Time::now(), 'expires_at' => Time::iso(Time::nowMs() + 10 * 60_000),
            ];
        });
    }

    /** Meet Hour API answers for live mode. */
    protected function fakeLive(): void
    {
        $this->http->on('api.meethour.io/oauth/token', ['access_token' => 'at', 'expires_in' => 3600]);
        $this->http->on('api.meethour.io/api/v1.2/meeting/schedulemeeting', ['success' => true, 'data' => ['meeting_id' => 'MHR1', 'passcode' => 'pw']]);
        $this->http->on('api.meethour.io/api/v1.2/getjwt', ['success' => true, 'jwt' => 'live-jwt']);
    }

    /** An unsigned JWT with these claims (the shape the smoke test decodes). */
    protected static function jwt(array $claims): string
    {
        $b64 = fn ($v) => rtrim(strtr(base64_encode((string) json_encode($v)), '+/', '-_'), '=');

        return $b64(['alg' => 'HS256', 'typ' => 'JWT']).'.'.$b64($claims).'.sig';
    }

    /** The claims of a JWT (no signature check). */
    protected static function claims(string $jwt): ?array
    {
        $part = explode('.', $jwt)[1] ?? '';
        $json = json_decode((string) base64_decode(strtr($part, '-_', '+/')), true);

        return is_array($json) ? $json : null;
    }

    // ---- Dates -----------------------------------------------------------------------------------------------------

    /** The next weekday (tomorrow, or Monday after a Friday or weekend), as YYYY-MM-DD in UTC. */
    protected function nextWeekday(): string
    {
        $d = (new \DateTimeImmutable('@'.intdiv(Time::nowMs(), 1000)))->modify('+1 day');
        while ((int) $d->format('N') >= 6) {
            $d = $d->modify('+1 day');
        }

        return $d->format('Y-m-d');
    }

    protected function firstFreeSlot(): string
    {
        foreach ($this->kit()->slots($this->nextWeekday())['slots'] as $slot) {
            if ($slot['available']) {
                return $slot['startsAt'];
            }
        }
        $this->fail('No free slot');
    }

    /** The start of the hour $days days from now, in milliseconds. */
    protected function startOfHourInDays(int $days): int
    {
        $ms = Time::nowMs() + $days * 86_400_000;

        return intdiv($ms, 3_600_000) * 3_600_000;
    }

    protected function signature(string $body, string $secret = 'demo-secret'): string
    {
        return MeetHour::sign($body, $secret);
    }

    /** Run $fn and check it throws the kit error $code (and status). */
    protected function expectKitError(callable $fn, string $code, ?int $status = null): void
    {
        try {
            $fn();
            $this->fail("Expected the kit error $code");
        } catch (\MeetHour\StarterKit\KitError $e) {
            $this->assertSame($code, $e->errorCode);
            if ($status !== null) {
                $this->assertSame($status, $e->status);
            }
        }
    }
}
