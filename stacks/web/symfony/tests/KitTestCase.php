<?php

declare(strict_types=1);

namespace App\Tests;

use App\Kit\Conference;
use App\Kit\Kit;
use App\Kit\KitEnv;
use App\Kit\KitError;
use App\Kit\KitService;
use App\Kit\MeetHour;
use App\Kit\Store;
use App\Kit\Time;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Symfony\Component\BrowserKit\Cookie;
use Symfony\Component\Clock\Clock;
use Symfony\Component\Clock\MockClock;
use Symfony\Component\Clock\NativeClock;

/**
 * Every test starts in demo mode with the clinic theme and the telehealth use case, an empty SQLite file and no real
 * HTTP (Meet Hour and Stripe answers are faked per test with $this->http, see FakeHttp). Requests go through Symfony's
 * kernel with WebTestCase's client; no server needed.
 */
abstract class KitTestCase extends WebTestCase
{
    protected KernelBrowser $client;

    /** The fake outgoing HTTP: FakeHttp's static routes and record. */
    protected FakeHttpView $http;

    private string $kitConfigPath;

    private string $dbPath;

    protected function setUp(): void
    {
        parent::setUp();
        $this->client = static::createClient();
        $this->client->disableReboot(); // one container per test, like one PHP process: faster, and the services see the same store
        if (! is_file($this->service(Kit::class)->base().'/kit/catalog.json')) {
            $this->markTestSkipped('kit/catalog.json is missing: in the starter kits repository run node scripts/create-kit.mjs --in-place');
        }
        Clock::set(new NativeClock());
        KitEnv::reset();
        $tmp = sys_get_temp_dir().'/kit-test-'.getmypid().'-'.bin2hex(random_bytes(4));
        $this->kitConfigPath = $tmp.'.config.json';
        $this->dbPath = $tmp.'.sqlite';
        KitEnv::set([
            'KIT_THEME' => '', 'KIT_USE_CASE' => '', 'KIT_APP_NAME' => '', 'KIT_TIMEZONE' => 'UTC', 'KIT_JOIN_EARLY_MINUTES' => '10',
            'KIT_PUBLIC_URL' => 'http://localhost:8000', 'HOST_ACCESS_CODE' => '', 'KIT_PRICE' => '', 'KIT_CURRENCY' => '',
            'KIT_BRAND_NAME' => '', 'KIT_BRAND_PRIMARY' => '', 'KIT_BRAND_ACCENT' => '', 'KIT_BRAND_LOGO_URL' => '',
            'STRIPE_SECRET_KEY' => '', 'STRIPE_WEBHOOK_SECRET' => '',
            'MEETHOUR_CLIENT_ID' => '', 'MEETHOUR_CLIENT_SECRET' => '', 'MEETHOUR_USERNAME' => '', 'MEETHOUR_PASSWORD' => '',
            'MEETHOUR_API_KEY' => '', 'MEETHOUR_WEBHOOK_SECRET' => '', 'MEETHOUR_API_BASE' => 'https://api.meethour.io',
            'MEETHOUR_CONFERENCE_DOMAIN' => 'meethour.io', 'MEETHOUR_SDK_RELEASE' => 'v2.4.6',
            'MEETHOUR_DEMO_TOKEN_URL' => 'https://api.meethour.io/api/v1.2/starter-kits/demo/token',
            'KIT_DB_PATH' => $this->dbPath,
        ]);
        Kit::$configPath = $this->kitConfigPath;
        Kit::$catalogPath = null;
        $this->writeKitConfig(['theme' => 'clinic', 'useCase' => 'telehealth']);
        FakeHttp::reset();
        $this->http = new FakeHttpView();
    }

    protected function tearDown(): void
    {
        foreach ([$this->kitConfigPath, $this->dbPath, $this->dbPath.'-wal', $this->dbPath.'-shm'] as $file) {
            @unlink($file);
        }
        Kit::$configPath = null;
        Kit::$catalogPath = null;
        KitEnv::reset();
        FakeHttp::reset();
        Clock::set(new NativeClock());
        parent::tearDown();
    }

    // ---- Services --------------------------------------------------------------------------------------------------

    /**
     * @template T of object
     *
     * @param  class-string<T>  $id
     * @return T
     */
    protected function service(string $id): object
    {
        return static::getContainer()->get($id);
    }

    protected function kit(): KitService
    {
        return $this->service(KitService::class);
    }

    protected function config(): Kit
    {
        return $this->service(Kit::class);
    }

    protected function store(): Store
    {
        return $this->service(Store::class);
    }

    protected function conference(): Conference
    {
        return $this->service(Conference::class);
    }

    // ---- Settings --------------------------------------------------------------------------------------------------

    /** Write the kit's kit.config.json (theme, useCase, brand, conference, products ...). */
    protected function writeKitConfig(array $config): void
    {
        file_put_contents($this->kitConfigPath, json_encode($config, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
        $this->config()->flush();
    }

    protected function env(array $values): void
    {
        KitEnv::set($values);
    }

    protected function useCase(string $key): void
    {
        KitEnv::set(['KIT_USE_CASE' => $key]);
    }

    protected function theme(string $key): void
    {
        KitEnv::set(['KIT_THEME' => $key]);
    }

    protected function liveMode(): void
    {
        KitEnv::set(['MEETHOUR_CLIENT_ID' => 'id', 'MEETHOUR_CLIENT_SECRET' => 's', 'MEETHOUR_USERNAME' => 'u', 'MEETHOUR_PASSWORD' => 'p',
            'MEETHOUR_API_KEY' => 'live-api-key', 'HOST_ACCESS_CODE' => 'live-code']);
    }

    /** Move the kit's clock (milliseconds since the epoch); it stays there until moved again. */
    protected function travelTo(int $ms): void
    {
        $at = (new \DateTimeImmutable('@'.intdiv($ms, 1000)))->modify(sprintf('+%d milliseconds', $ms % 1000));
        Clock::set(new MockClock($at));
    }

    // ---- Requests --------------------------------------------------------------------------------------------------

    /** A request to the app; $body: an array (sent as JSON) or a raw string. Cookies are only the ones given. */
    protected function call(string $method, string $uri, array|string|null $body = null, array $headers = [], array $cookies = []): TestResponse
    {
        $headers = ['Host' => 'localhost:8000', 'Accept' => 'application/json', 'Content-Type' => 'application/json', ...$headers];
        $jar = $this->client->getCookieJar();
        $jar->clear();
        foreach ($cookies as $name => $value) {
            $jar->set(new Cookie($name, $value, null, '/', explode(':', $headers['Host'])[0]));
        }
        $server = ['REMOTE_ADDR' => '127.0.0.1'];
        foreach ($headers as $name => $value) {
            $key = strtoupper(str_replace('-', '_', $name));
            $server[in_array($key, ['CONTENT_TYPE', 'CONTENT_LENGTH'], true) ? $key : 'HTTP_'.$key] = $value;
        }
        $this->client->request($method, 'http://'.$headers['Host'].$uri, [], [], $server, is_array($body) ? (string) json_encode($body) : $body);

        return new TestResponse($this->client->getResponse());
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
        return ['X-Host-Code' => $this->config()->hostCode()];
    }

    // ---- Fake answers ----------------------------------------------------------------------------------------------

    /**
     * The portal's demo token answer: the meeting asked for (or a new one), a 10-minute expiry, and a JWT shaped like
     * Meet Hour's (context.user.moderator) for the role asked: host → moderator, guest → participant.
     */
    protected function fakeDemo(): void
    {
        FakeHttp::on('api.meethour.io/api/v1.2/starter-kits/demo/token', function (array $r) {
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
        FakeHttp::on('api.meethour.io/oauth/token', ['access_token' => 'at', 'expires_in' => 3600]);
        FakeHttp::on('api.meethour.io/api/v1.2/meeting/schedulemeeting', ['success' => true, 'data' => ['meeting_id' => 'MHR1', 'passcode' => 'pw']]);
        FakeHttp::on('api.meethour.io/api/v1.2/getjwt', ['success' => true, 'jwt' => 'live-jwt']);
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

    /** HTML-escaped text, as Twig writes it. */
    protected static function e(string $text): string
    {
        return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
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
        } catch (KitError $e) {
            $this->assertSame($code, $e->errorCode);
            if ($status !== null) {
                $this->assertSame($status, $e->status);
            }
        }
    }
}
