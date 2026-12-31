<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use Drupal\Core\DependencyInjection\ContainerBuilder;
use Drupal\KernelTests\KernelTestBase;
use Drupal\meethour_kit\Kit\Conference;
use Drupal\meethour_kit\Kit\Kit;
use Drupal\meethour_kit\Kit\KitEnv;
use Drupal\meethour_kit\Kit\KitError;
use Drupal\meethour_kit\Kit\KitService;
use Drupal\meethour_kit\Kit\MeetHour;
use Drupal\meethour_kit\Kit\Store;
use Drupal\meethour_kit\Kit\Time;
use GuzzleHttp\Client;
use Symfony\Component\HttpFoundation\Request;

/**
 * What the module's kernel tests share: a Drupal site with the module, its tables and routes, and faked HTTP.
 *
 * Every test starts in demo mode with the clinic theme and the telehealth use case, empty kit tables and no real HTTP
 * (Meet Hour and Stripe answers are faked per test with $this->http, see FakeHttp). Requests go through Drupal's own
 * HTTP kernel (routing, access checks, controllers, exception subscribers); no web server needed.
 */
abstract class KitKernelTestBase extends KernelTestBase {

  /**
   * {@inheritdoc}
   */
  protected static $modules = ['system', 'user', 'meethour_kit'];

  /**
   * The fake outgoing HTTP: FakeHttp's routes and record.
   */
  protected FakeHttpView $http;

  /**
   * The kit.config.json of this test.
   */
  private string $kitConfigPath;

  /**
   * {@inheritdoc}
   */
  public function register(ContainerBuilder $container): void {
    parent::register($container);
    // Outgoing HTTP is faked: nothing is ever sent to Meet Hour or Stripe.
    $container->register('http_client', Client::class)->setFactory([FakeHttp::class, 'client']);
  }

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();
    $this->installSchema('meethour_kit', [Store::SESSIONS, Store::BOOKINGS, Store::ORDERS, Store::EVENTS, Store::SETTINGS]);
    $this->installConfig(['system']);
    $this->container->get('module_handler')->loadInclude('meethour_kit', 'install');
    meethour_kit_install(FALSE);
    $this->container->get('router.builder')->rebuild();
    if (!is_file($this->kitConfig()->base() . '/kit/catalog.json')) {
      $this->markTestSkipped('kit/catalog.json is missing: in the starter kits repository run node scripts/create-kit.mjs --in-place');
    }
    Time::freeze(NULL);
    KitEnv::reset();
    $this->kitConfigPath = sys_get_temp_dir() . '/kit-test-' . getmypid() . '-' . bin2hex(random_bytes(4)) . '.config.json';
    KitEnv::set([
      'KIT_THEME' => '',
      'KIT_USE_CASE' => '',
      'KIT_APP_NAME' => '',
      'KIT_TIMEZONE' => 'UTC',
      'KIT_JOIN_EARLY_MINUTES' => '10',
      'KIT_PUBLIC_URL' => 'http://localhost:8080',
      'HOST_ACCESS_CODE' => '',
      'KIT_PRICE' => '',
      'KIT_CURRENCY' => '',
      'KIT_BRAND_NAME' => '',
      'KIT_BRAND_PRIMARY' => '',
      'KIT_BRAND_ACCENT' => '',
      'KIT_BRAND_LOGO_URL' => '',
      'STRIPE_SECRET_KEY' => '',
      'STRIPE_WEBHOOK_SECRET' => '',
      'MEETHOUR_CLIENT_ID' => '',
      'MEETHOUR_CLIENT_SECRET' => '',
      'MEETHOUR_USERNAME' => '',
      'MEETHOUR_PASSWORD' => '',
      'MEETHOUR_API_KEY' => '',
      'MEETHOUR_WEBHOOK_SECRET' => '',
      'MEETHOUR_API_BASE' => 'https://api.meethour.io',
      'MEETHOUR_CONFERENCE_DOMAIN' => 'meethour.io',
      'MEETHOUR_SDK_RELEASE' => 'v2.4.6',
      'MEETHOUR_DEMO_TOKEN_URL' => 'https://api.meethour.io/api/v1.2/starter-kits/demo/token',
    ]);
    Kit::$configPath = $this->kitConfigPath;
    Kit::$catalogPath = NULL;
    $this->writeKitConfig(['theme' => 'clinic', 'useCase' => 'telehealth']);
    FakeHttp::reset();
    $this->http = new FakeHttpView();
  }

  /**
   * {@inheritdoc}
   */
  protected function tearDown(): void {
    if (isset($this->kitConfigPath)) {
      @unlink($this->kitConfigPath);
    }
    Kit::$configPath = NULL;
    Kit::$catalogPath = NULL;
    KitEnv::reset();
    FakeHttp::reset();
    Time::freeze(NULL);
    parent::tearDown();
  }

  /**
   * A service of the module, by class.
   */
  protected function service(string $id): object {
    return $this->container->get($id);
  }

  /**
   * The kit's logic.
   */
  protected function kit(): KitService {
    return $this->service(KitService::class);
  }

  /**
   * The kit's configuration (theme, use case, settings).
   */
  protected function kitConfig(): Kit {
    return $this->service(Kit::class);
  }

  /**
   * The kit's store.
   */
  protected function store(): Store {
    return $this->service(Store::class);
  }

  /**
   * The Meeting settings.
   */
  protected function conference(): Conference {
    return $this->service(Conference::class);
  }

  /**
   * Write the kit's kit.config.json (theme, useCase, brand, conference, products ...).
   */
  protected function writeKitConfig(array $config): void {
    file_put_contents($this->kitConfigPath, json_encode($config, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    $this->kitConfig()->flush();
  }

  /**
   * Set kit settings (they win over the environment).
   */
  protected function env(array $values): void {
    KitEnv::set($values);
  }

  /**
   * Use another use case.
   */
  protected function useCase(string $key): void {
    KitEnv::set(['KIT_USE_CASE' => $key]);
  }

  /**
   * Use another theme.
   */
  protected function theme(string $key): void {
    KitEnv::set(['KIT_THEME' => $key]);
  }

  /**
   * Live mode: the four Meet Hour account values, an API key and a host code.
   */
  protected function liveMode(): void {
    KitEnv::set([
      'MEETHOUR_CLIENT_ID' => 'id',
      'MEETHOUR_CLIENT_SECRET' => 's',
      'MEETHOUR_USERNAME' => 'u',
      'MEETHOUR_PASSWORD' => 'p',
      'MEETHOUR_API_KEY' => 'live-api-key',
      'HOST_ACCESS_CODE' => 'live-code',
    ]);
  }

  /**
   * Move the kit's clock (milliseconds since the epoch); it stays there until moved again.
   */
  protected function travelTo(int $ms): void {
    Time::freeze($ms);
  }

  /**
   * A request to the site; $body: an array (sent as JSON) or a raw string. Cookies are only the ones given.
   */
  protected function call(string $method, string $uri, array|string|null $body = NULL, array $headers = [], array $cookies = []): TestResponse {
    $headers = ['Host' => 'localhost:8080', 'Accept' => 'application/json', 'Content-Type' => 'application/json', ...$headers];
    // Drupal's request time (flood control, for one) follows the kit's clock.
    $server = [
      'REMOTE_ADDR' => '127.0.0.1',
      'SERVER_PORT' => explode(':', $headers['Host'])[1] ?? '80',
      'REQUEST_TIME' => intdiv(Time::nowMs(), 1000),
      'REQUEST_TIME_FLOAT' => Time::nowMs() / 1000,
    ];
    foreach ($headers as $name => $value) {
      $key = strtoupper(str_replace('-', '_', $name));
      $server[in_array($key, ['CONTENT_TYPE', 'CONTENT_LENGTH'], TRUE) ? $key : 'HTTP_' . $key] = $value;
    }
    $request = Request::create('http://' . $headers['Host'] . $uri, $method, [], $cookies, [], $server, is_array($body) ? (string) json_encode($body) : $body);
    $response = $this->container->get('http_kernel')->handle($request);

    return new TestResponse($response);
  }

  /**
   * GET a page.
   */
  protected function get(string $uri, array $headers = [], array $cookies = []): TestResponse {
    return $this->call('GET', $uri, NULL, ['Accept' => 'text/html', ...$headers], $cookies);
  }

  /**
   * GET from the kit API.
   */
  protected function getJson(string $uri, array $headers = [], array $cookies = []): TestResponse {
    return $this->call('GET', $uri, NULL, $headers, $cookies);
  }

  /**
   * POST to the kit API.
   */
  protected function postJson(string $uri, array|string $body = [], array $headers = [], array $cookies = []): TestResponse {
    return $this->call('POST', $uri, $body, $headers, $cookies);
  }

  /**
   * The host code header.
   */
  protected function signHost(): array {
    return ['X-Host-Code' => $this->kitConfig()->hostCode()];
  }

  /**
   * The portal's demo token answer.
   *
   * The meeting asked for (or a new one), a 10-minute expiry, and a JWT shaped like Meet Hour's
   * (context.user.moderator) for the role asked: host → moderator, guest → participant.
   */
  protected function fakeDemo(): void {
    FakeHttp::on('api.meethour.io/api/v1.2/starter-kits/demo/token', function (array $r) {
      $body = json_decode((string) $r['body'], TRUE);

      return [
        'success' => TRUE,
        'meeting_id' => $body['meeting_id'] ?? 'MH26123099',
        'passcode' => 'pass1234',
        'jwt' => self::jwt(['context' => ['user' => ['name' => $body['name'], 'moderator' => $body['role'] === 'host']], 'role' => $body['role']]),
        'domain' => 'meethour.io',
        'api_key' => 'key',
        'starts_at' => Time::now(),
        'expires_at' => Time::iso(Time::nowMs() + 10 * 60_000),
      ];
    });
  }

  /**
   * Meet Hour API answers for live mode.
   */
  protected function fakeLive(): void {
    FakeHttp::on('api.meethour.io/oauth/token', ['access_token' => 'at', 'expires_in' => 3600]);
    FakeHttp::on('api.meethour.io/api/v1.2/meeting/schedulemeeting', ['success' => TRUE, 'data' => ['meeting_id' => 'MHR1', 'passcode' => 'pw']]);
    FakeHttp::on('api.meethour.io/api/v1.2/getjwt', ['success' => TRUE, 'jwt' => 'live-jwt']);
  }

  /**
   * An unsigned JWT with these claims (the shape the smoke test decodes).
   */
  protected static function jwt(array $claims): string {
    $b64 = fn ($v) => rtrim(strtr(base64_encode((string) json_encode($v)), '+/', '-_'), '=');

    return $b64(['alg' => 'HS256', 'typ' => 'JWT']) . '.' . $b64($claims) . '.sig';
  }

  /**
   * The claims of a JWT (no signature check).
   */
  protected static function claims(string $jwt): ?array {
    $part = explode('.', $jwt)[1] ?? '';
    $json = json_decode((string) base64_decode(strtr($part, '-_', '+/')), TRUE);

    return is_array($json) ? $json : NULL;
  }

  /**
   * HTML-escaped text, as Twig writes it.
   */
  protected static function e(string $text): string {
    return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
  }

  /**
   * The next weekday (tomorrow, or Monday after a Friday or weekend), as YYYY-MM-DD in UTC.
   */
  protected function nextWeekday(): string {
    $d = (new \DateTimeImmutable('@' . intdiv(Time::nowMs(), 1000)))->modify('+1 day');
    while ((int) $d->format('N') >= 6) {
      $d = $d->modify('+1 day');
    }

    return $d->format('Y-m-d');
  }

  /**
   * The first free slot on the next weekday.
   */
  protected function firstFreeSlot(): string {
    foreach ($this->kit()->slots($this->nextWeekday())['slots'] as $slot) {
      if ($slot['available']) {
        return $slot['startsAt'];
      }
    }
    $this->fail('No free slot');
  }

  /**
   * The start of the hour $days days from now, in milliseconds.
   */
  protected function startOfHourInDays(int $days): int {
    $ms = Time::nowMs() + $days * 86_400_000;

    return intdiv($ms, 3_600_000) * 3_600_000;
  }

  /**
   * A Meet Hour webhook signature.
   */
  protected function signature(string $body, string $secret = 'demo-secret'): string {
    return MeetHour::sign($body, $secret);
  }

  /**
   * Run $fn and check it throws the kit error $code (and status).
   */
  protected function expectKitError(callable $fn, string $code, ?int $status = NULL): void {
    try {
      $fn();
      $this->fail("Expected the kit error $code");
    }
    catch (KitError $e) {
      $this->assertSame($code, $e->errorCode);
      if ($status !== NULL) {
        $this->assertSame($status, $e->status);
      }
    }
  }

}
