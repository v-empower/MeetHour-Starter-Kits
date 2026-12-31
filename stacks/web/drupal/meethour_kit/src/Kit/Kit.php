<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Kit;

/**
 * Kit configuration: which theme and use case this site is, and the kit's settings.
 *
 * The theme and use case come from kit.config.json (in the module folder, or the folder above it while developing),
 * overridable with KIT_THEME / KIT_USE_CASE, and are read from kit/catalog.json (the 22 Meet Hour dashboard themes and
 * the use cases with their texts). Settings come from KitEnv (environment, then settings.php).
 */
final class Kit {

  /**
   * Tests: another kit.config.json.
   */
  public static ?string $configPath = NULL;

  /**
   * Tests: another catalog.
   */
  public static ?string $catalogPath = NULL;

  private ?array $catalog = NULL;

  private ?array $config = NULL;

  private ?string $loadedFrom = NULL;

  public function __construct(private readonly KitEnv $env) {}

  /**
   * The module folder: kit/catalog.json, kit.config.json, themes/, assets/, templates/.
   */
  public function base(): string {
    return dirname(__DIR__, 2);
  }

  /**
   * A setting (see KitEnv).
   */
  public function env(string $key): string {
    return $this->env->get($key);
  }

  /**
   * Forget the files read so far (tests, or after kit.config.json changed).
   */
  public function flush(): void {
    $this->catalog = $this->config = $this->loadedFrom = NULL;
  }

  /**
   * The kit.config.json in use: the module's own, else the one in the folder above (web/kit.config.json in a kit).
   */
  public function configPath(): string {
    if (self::$configPath !== NULL) {
      return self::$configPath;
    }
    $own = $this->base() . '/kit.config.json';

    return is_file($own) || !is_file(dirname($this->base()) . '/kit.config.json') ? $own : dirname($this->base()) . '/kit.config.json';
  }

  /**
   * Read the catalog and kit.config.json once (again when the tests point elsewhere).
   */
  private function load(): void {
    $catalogPath = self::$catalogPath ?? $this->base() . '/kit/catalog.json';
    $configPath = $this->configPath();
    if ($this->catalog !== NULL && $this->loadedFrom === $catalogPath . '|' . $configPath) {
      return;
    }
    if (!is_file($catalogPath)) {
      throw new \RuntimeException("The theme catalog is missing ($catalogPath). Kits come with it; in the starter kits repository run: node scripts/create-kit.mjs --in-place");
    }
    $this->catalog = json_decode((string) file_get_contents($catalogPath), TRUE, 512, JSON_THROW_ON_ERROR);
    $config = is_file($configPath) ? json_decode((string) file_get_contents($configPath), TRUE) : NULL;
    $this->config = is_array($config) ? $config : [];
    $this->loadedFrom = $catalogPath . '|' . $configPath;
  }

  /**
   * The catalog: themes, use cases, conference toolbar and config options.
   */
  public function catalog(): array {
    $this->load();

    return $this->catalog;
  }

  /**
   * The file kit.config.json: theme, useCase, appName, brand (my-brand kits), conference (Studio choices), products.
   */
  public function config(): array {
    $this->load();

    return $this->config;
  }

  /**
   * The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes.
   */
  public function theme(): array {
    $key = $this->env('KIT_THEME') ?: ($this->config()['theme'] ?? NULL) ?: 'clinic';
    if ($key === 'my-brand') {
      return $this->brandTheme($this->findTheme('corporate') ?? $this->catalog()['themes'][0]);
    }

    return $this->findTheme((string) $key) ?? $this->findTheme('clinic');
  }

  /**
   * A catalog theme by key, or NULL.
   */
  private function findTheme(string $key): ?array {
    foreach ($this->catalog()['themes'] as $theme) {
      if ($theme['key'] === $key) {
        return $theme;
      }
    }

    return NULL;
  }

  /**
   * The theme "My brand".
   *
   * The .env values (KIT_BRAND_NAME, KIT_BRAND_PRIMARY, KIT_BRAND_ACCENT, KIT_BRAND_LOGO_URL, written by the Studio
   * download) over kit.config.json "brand" over the corporate theme (texts, photo, icons). A KIT_BRAND_PRIMARY sets
   * all the colours: primary_hover is the same colour and dark is it 55% of the way to black.
   */
  private function brandTheme(array $base): array {
    $brand = is_array($this->config()['brand'] ?? NULL) ? $this->config()['brand'] : [];
    $brandColors = is_array($brand['colors'] ?? NULL) ? $brand['colors'] : [];
    $envPrimary = self::hex($this->env('KIT_BRAND_PRIMARY'));
    $primary = $envPrimary ?? $brandColors['primary'] ?? $base['colors']['primary'];
    $accent = self::hex($this->env('KIT_BRAND_ACCENT')) ?? $brandColors['accent'] ?? $base['colors']['accent'];
    $colors = $envPrimary
      ? ['primary' => $primary, 'primary_hover' => $primary, 'dark' => self::mixDark($primary), 'accent' => $accent, 'on_primary' => '#ffffff']
      : array_merge($base['colors'], $brandColors, ['accent' => $accent]);
    $envLogo = $this->env('KIT_BRAND_LOGO_URL');
    $logo = str_starts_with($envLogo, 'https://') ? $envLogo : ($brand['logo'] ?? NULL);

    return array_merge($base, $brand, [
      'key' => 'my-brand',
      'name' => $this->env('KIT_BRAND_NAME') ?: ($brand['name'] ?? NULL) ?: $base['name'],
      'colors' => $colors,
      'logo' => $logo,
      'texts' => array_merge($base['texts'], self::stripEmpty(is_array($brand['texts'] ?? NULL) ? $brand['texts'] : [])),
    ]);
  }

  /**
   * A colour as #aabbcc (lower case), or NULL for anything else.
   */
  private static function hex(string $value): ?string {
    return preg_match('/^#[0-9a-f]{6}$/i', trim($value)) ? strtolower(trim($value)) : NULL;
  }

  /**
   * A colour 55% of the way to black (the brand's dark shade for footers and bands).
   */
  public static function mixDark(string $hex): string {
    $n = hexdec(substr($hex, 1, 6));

    return '#' . implode('', array_map(fn ($v) => sprintf('%02x', (int) floor($v * 0.45 + 0.5)), [($n >> 16) & 255, ($n >> 8) & 255, $n & 255]));
  }

  /**
   * The use case (KIT_USE_CASE, else kit.config.json, else the theme's default).
   */
  public function useCase(): array {
    $catalog = $this->catalog();
    $key = $this->env('KIT_USE_CASE') ?: ($this->config()['useCase'] ?? NULL) ?: ($this->theme()['defaultUseCase'] ?? NULL) ?: 'telehealth';

    return $catalog['useCases'][$key] ?? $catalog['useCases']['telehealth'];
  }

  /**
   * The app's name: KIT_APP_NAME, kit.config.json appName, the brand's name (my-brand) or the theme's name.
   */
  public function appName(): string {
    $config = $this->config();
    $mine = ($this->env('KIT_THEME') ?: ($config['theme'] ?? NULL)) === 'my-brand';
    $brandName = $mine ? ($this->env('KIT_BRAND_NAME') ?: ($config['brand']['name'] ?? NULL)) : NULL;

    return (string) ($this->env('KIT_APP_NAME') ?: ($config['appName'] ?? NULL) ?: $brandName ?: $this->theme()['name']);
  }

  /**
   * The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}.
   */
  public function vars(): array {
    $u = $this->useCase();

    return [
      'noun' => $u['session']['noun'],
      'nounPlural' => $u['session']['nounPlural'],
      'host' => mb_strtolower($u['hostLabel']),
      'guest' => mb_strtolower($u['guestLabel']),
    ];
  }

  /**
   * Fill {noun}, {host}, {guest} ... in a text and start it with a capital letter.
   */
  public function fill(?string $text, array $extra = []): string {
    $vars = array_merge($this->vars(), $extra);
    $out = (string) preg_replace_callback('/\{(\w+)\}/', fn ($m) => array_key_exists($m[1], $vars) ? (string) $vars[$m[1]] : $m[0], (string) $text);

    return mb_strtoupper(mb_substr($out, 0, 1)) . mb_substr($out, 1);
  }

  /**
   * Which session kind the use case's flow books.
   */
  public function sessionKind(): string {
    return ['one_to_one' => 'slot', 'queue' => 'queue', 'group' => 'group', 'webinar' => 'webinar'][$this->useCase()['flow']] ?? 'slot';
  }

  /**
   * The mode: live when all four Meet Hour account values are set, demo when any is empty.
   */
  public function mode(): string {
    return $this->clientId() && $this->clientSecret() && $this->username() && $this->password() ? 'live' : 'demo';
  }

  /**
   * MEETHOUR_CLIENT_ID.
   */
  public function clientId(): string {
    return $this->env('MEETHOUR_CLIENT_ID');
  }

  /**
   * MEETHOUR_CLIENT_SECRET.
   */
  public function clientSecret(): string {
    return $this->env('MEETHOUR_CLIENT_SECRET');
  }

  /**
   * MEETHOUR_USERNAME: the account that owns the meetings.
   */
  public function username(): string {
    return $this->env('MEETHOUR_USERNAME');
  }

  /**
   * MEETHOUR_PASSWORD.
   */
  public function password(): string {
    return $this->env('MEETHOUR_PASSWORD');
  }

  /**
   * MEETHOUR_API_KEY: lets the web page load the meeting.
   */
  public function apiKey(): string {
    return $this->env('MEETHOUR_API_KEY');
  }

  /**
   * The webhook signing secret (demo mode: "demo-secret").
   */
  public function webhookSecret(): string {
    return $this->env('MEETHOUR_WEBHOOK_SECRET') ?: ($this->mode() === 'demo' ? 'demo-secret' : '');
  }

  /**
   * MEETHOUR_API_BASE without the trailing slash.
   */
  public function apiBase(): string {
    return rtrim($this->env('MEETHOUR_API_BASE') ?: 'https://api.meethour.io', '/');
  }

  /**
   * The conference domain (MEETHOUR_CONFERENCE_DOMAIN).
   */
  public function domain(): string {
    return $this->env('MEETHOUR_CONFERENCE_DOMAIN') ?: 'meethour.io';
  }

  /**
   * The External API script release (MEETHOUR_SDK_RELEASE).
   */
  public function sdkRelease(): string {
    return $this->env('MEETHOUR_SDK_RELEASE') ?: 'v2.4.6';
  }

  /**
   * The portal's demo token address (MEETHOUR_DEMO_TOKEN_URL).
   */
  public function demoUrl(): string {
    return $this->env('MEETHOUR_DEMO_TOKEN_URL') ?: 'https://api.meethour.io/api/v1.2/starter-kits/demo/token';
  }

  /**
   * The code that opens the host dashboard: HOST_ACCESS_CODE, "demo" in demo mode when empty, else none.
   */
  public function hostCode(): string {
    return $this->env('HOST_ACCESS_CODE') ?: ($this->mode() === 'demo' ? 'demo' : '');
  }

  /**
   * The kit's time zone (KIT_TIMEZONE, UTC when empty or unknown).
   */
  public function timezone(): string {
    $tz = $this->env('KIT_TIMEZONE') ?: 'UTC';
    try {
      return (new \DateTimeZone($tz))->getName();
    }
    catch (\Exception) {
      return 'UTC';
    }
  }

  /**
   * How many minutes before the start guests may join (KIT_JOIN_EARLY_MINUTES, default 10).
   */
  public function joinEarlyMinutes(): int {
    $v = $this->env('KIT_JOIN_EARLY_MINUTES');

    return is_numeric($v) ? (int) $v : 10;
  }

  /**
   * The setting KIT_PUBLIC_URL without the trailing slash, or '' when not set.
   */
  public function publicUrl(): string {
    return rtrim($this->env('KIT_PUBLIC_URL'), '/');
  }

  /**
   * The payment provider: "stripe" with STRIPE_SECRET_KEY, else "test" (the Pay button marks it paid).
   */
  public function paymentProvider(): string {
    return $this->stripeSecret() !== '' ? 'stripe' : 'test';
  }

  /**
   * STRIPE_SECRET_KEY.
   */
  public function stripeSecret(): string {
    return $this->env('STRIPE_SECRET_KEY');
  }

  /**
   * STRIPE_WEBHOOK_SECRET.
   */
  public function stripeWebhookSecret(): string {
    return $this->env('STRIPE_WEBHOOK_SECRET');
  }

  /**
   * The use case's payment with the .env overrides, or NULL when it takes no payments.
   *
   * @return array{mode: string, price: ?int, currency: ?string, label: ?string}|null
   *   The payment mode, booking price, currency and label.
   */
  public function payment(): ?array {
    $p = $this->useCase()['payment'] ?? NULL;
    if (!is_array($p) || !in_array($p['mode'] ?? NULL, ['booking', 'products'], TRUE)) {
      return NULL;
    }
    if ($p['mode'] === 'products') {
      $first = $this->products()[0] ?? NULL;

      return ['mode' => 'products', 'price' => NULL, 'currency' => $first['currency'] ?? NULL, 'label' => NULL];
    }
    $price = $this->env('KIT_PRICE');
    $currency = strtoupper($this->env('KIT_CURRENCY'));

    return [
      'mode' => 'booking',
      'price' => ctype_digit($price) && (int) $price > 0 ? (int) $price : max(0, (int) ($p['price'] ?? 0)),
      'currency' => preg_match('/^[A-Z]{3}$/', $currency) ? $currency : strtoupper((string) ($p['currency'] ?? 'USD')),
      'label' => (string) ($p['label'] ?? 'Booking'),
    ];
  }

  /**
   * The payments block of GET /api/kit/config: { provider, mode, price, currency, label }, or NULL.
   */
  public function payments(): ?array {
    $p = $this->payment();

    return $p === NULL ? NULL : ['provider' => $this->paymentProvider(), ...$p];
  }

  /**
   * Paid bookings: a new booking is unpaid until the guest pays.
   */
  public function paidBookings(): bool {
    $p = $this->payment();

    return ($p['mode'] ?? NULL) === 'booking' && $p['price'] > 0;
  }

  /**
   * The products for sale (payment.mode "products"): kit.config.json "products" replaces the use case's list.
   *
   * @return list<array{id: string, name: string, description: string, price: int, currency: string, imageUrl: string}>
   *   The products, cleaned up.
   */
  public function products(): array {
    $u = $this->useCase();
    if (($u['payment']['mode'] ?? NULL) !== 'products') {
      return [];
    }
    $own = $this->config()['products'] ?? NULL;
    $list = is_array($own) && array_is_list($own) ? $own : ($u['products'] ?? []);
    $out = [];
    foreach ($list as $p) {
      $id = is_array($p) && is_scalar($p['id'] ?? NULL) ? trim((string) $p['id']) : '';
      $price = is_array($p) && is_numeric($p['price'] ?? NULL) ? (int) $p['price'] : 0;
      if ($id === '' || $price <= 0) {
        continue;
      }
      $currency = strtoupper(is_string($p['currency'] ?? NULL) ? $p['currency'] : '');
      $image = (string) ($p['imageUrl'] ?? $p['image'] ?? '');
      $out[] = [
        'id' => mb_substr($id, 0, 64),
        'name' => mb_substr((string) ($p['name'] ?? $id), 0, 120),
        'description' => mb_substr((string) ($p['description'] ?? ''), 0, 300),
        'price' => $price,
        'currency' => preg_match('/^[A-Z]{3}$/', $currency) ? $currency : 'USD',
        'imageUrl' => preg_match('#^(https://|/)#', $image) ? $image : '',
      ];
    }

    return $out;
  }

  /**
   * The values that are not empty.
   */
  private static function stripEmpty(array $values): array {
    return array_filter($values, fn ($v) => is_array($v) ? count($v) > 0 : ($v !== '' && $v !== NULL));
  }

}
