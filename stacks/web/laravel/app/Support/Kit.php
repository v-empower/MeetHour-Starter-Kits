<?php

namespace App\Support;

use DateTimeZone;
use Exception;
use RuntimeException;

/**
 * Kit configuration: which theme and use case this app is (kit.config.json, overridable with KIT_THEME /
 * KIT_USE_CASE), read from kit/catalog.json (the 22 Meet Hour dashboard themes and the use cases with their texts),
 * and the kit's environment (config/kit.php).
 */
final class Kit
{
    private static ?array $catalog = null;

    private static ?array $config = null;

    private static ?string $loadedFrom = null;

    /** Forget the files read so far (tests, or after kit.config.json changed). */
    public static function flush(): void
    {
        self::$catalog = self::$config = self::$loadedFrom = null;
    }

    private static function load(): void
    {
        $catalogPath = (string) config('kit.catalog_path');
        $configPath = (string) config('kit.config_path');
        if (self::$catalog !== null && self::$loadedFrom === $catalogPath.'|'.$configPath) {
            return;
        }
        if (! is_file($catalogPath)) {
            throw new RuntimeException("The theme catalog is missing ($catalogPath). Kits come with it; in the starter kits repository run: node scripts/create-kit.mjs --in-place");
        }
        self::$catalog = json_decode((string) file_get_contents($catalogPath), true, 512, JSON_THROW_ON_ERROR);
        self::$config = is_file($configPath) ? (json_decode((string) file_get_contents($configPath), true) ?: []) : [];
        self::$loadedFrom = $catalogPath.'|'.$configPath;
    }

    public static function catalog(): array
    {
        self::load();

        return self::$catalog;
    }

    /** kit.config.json: theme, useCase, appName, brand (my-brand kits), conference (Studio choices). */
    public static function config(): array
    {
        self::load();

        return self::$config;
    }

    /** The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes. */
    public static function theme(): array
    {
        $catalog = self::catalog();
        $key = self::setting('theme') ?: (self::config()['theme'] ?? null) ?: 'clinic';
        $find = fn (string $k) => collect($catalog['themes'])->firstWhere('key', $k);
        if ($key === 'my-brand') {
            return self::brandTheme($find('corporate') ?? $catalog['themes'][0]);
        }

        return $find($key) ?? $find('clinic');
    }

    /**
     * "My brand": .env (KIT_BRAND_NAME, KIT_BRAND_PRIMARY, KIT_BRAND_ACCENT, KIT_BRAND_LOGO_URL, written by the Studio
     * download) over kit.config.json "brand" over the corporate theme (texts, photo, icons). A KIT_BRAND_PRIMARY sets
     * all the colours: primary_hover is the same colour and dark is it 55% of the way to black.
     */
    private static function brandTheme(array $base): array
    {
        $brand = is_array(self::config()['brand'] ?? null) ? self::config()['brand'] : [];
        $brandColors = is_array($brand['colors'] ?? null) ? $brand['colors'] : [];
        $envPrimary = self::hex(self::setting('brand.primary'));
        $primary = $envPrimary ?? $brandColors['primary'] ?? $base['colors']['primary'];
        $accent = self::hex(self::setting('brand.accent')) ?? $brandColors['accent'] ?? $base['colors']['accent'];
        $colors = $envPrimary
            ? ['primary' => $primary, 'primary_hover' => $primary, 'dark' => self::mixDark($primary), 'accent' => $accent, 'on_primary' => '#ffffff']
            : array_merge($base['colors'], $brandColors, ['accent' => $accent]);
        $envLogo = self::setting('brand.logo_url');
        $logo = str_starts_with($envLogo, 'https://') ? $envLogo : ($brand['logo'] ?? null);

        return array_merge($base, $brand, [
            'key' => 'my-brand',
            'name' => self::setting('brand.name') ?: ($brand['name'] ?? null) ?: $base['name'],
            'colors' => $colors,
            'logo' => $logo,
            'texts' => array_merge($base['texts'], self::stripEmpty(is_array($brand['texts'] ?? null) ? $brand['texts'] : [])),
        ]);
    }

    /** #aabbcc (lower case), or null for anything else. */
    private static function hex(string $value): ?string
    {
        return preg_match('/^#[0-9a-f]{6}$/i', trim($value)) ? strtolower(trim($value)) : null;
    }

    /** A colour 55% of the way to black (the brand's dark shade for footers and bands). */
    public static function mixDark(string $hex): string
    {
        $n = hexdec(substr($hex, 1, 6));

        return '#'.implode('', array_map(fn ($v) => sprintf('%02x', (int) floor($v * 0.45 + 0.5)), [($n >> 16) & 255, ($n >> 8) & 255, $n & 255]));
    }

    public static function useCase(): array
    {
        $catalog = self::catalog();
        $key = self::setting('use_case') ?: (self::config()['useCase'] ?? null) ?: (self::theme()['defaultUseCase'] ?? null) ?: 'telehealth';

        return $catalog['useCases'][$key] ?? $catalog['useCases']['telehealth'];
    }

    public static function appName(): string
    {
        $config = self::config();
        $mine = (self::setting('theme') ?: ($config['theme'] ?? null)) === 'my-brand';
        $brandName = $mine ? (self::setting('brand.name') ?: ($config['brand']['name'] ?? null)) : null;

        return (string) (self::setting('app_name') ?: ($config['appName'] ?? null) ?: $brandName ?: self::theme()['name']);
    }

    /** The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}. */
    public static function vars(): array
    {
        $u = self::useCase();

        return [
            'noun' => $u['session']['noun'],
            'nounPlural' => $u['session']['nounPlural'],
            'host' => mb_strtolower($u['hostLabel']),
            'guest' => mb_strtolower($u['guestLabel']),
        ];
    }

    /** Fill {noun}, {host}, {guest} ... in a text and start it with a capital letter. */
    public static function fill(?string $text, array $extra = []): string
    {
        $vars = array_merge(self::vars(), $extra);
        $out = preg_replace_callback('/\{(\w+)\}/', fn ($m) => array_key_exists($m[1], $vars) ? (string) $vars[$m[1]] : $m[0], (string) $text);

        return mb_strtoupper(mb_substr($out, 0, 1)).mb_substr($out, 1);
    }

    /** Which session kind the use case's flow books. */
    public static function sessionKind(): string
    {
        return ['one_to_one' => 'slot', 'queue' => 'queue', 'group' => 'group', 'webinar' => 'webinar'][self::useCase()['flow']] ?? 'slot';
    }

    // ---- Environment -------------------------------------------------------------------------------------------

    public static function mode(): string
    {
        return self::clientId() && self::clientSecret() && self::username() && self::password() ? 'live' : 'demo';
    }

    public static function clientId(): string
    {
        return self::meethour('client_id');
    }

    public static function clientSecret(): string
    {
        return self::meethour('client_secret');
    }

    public static function username(): string
    {
        return self::meethour('username');
    }

    public static function password(): string
    {
        return self::meethour('password');
    }

    public static function apiKey(): string
    {
        return self::meethour('api_key');
    }

    public static function webhookSecret(): string
    {
        return self::meethour('webhook_secret') ?: (self::mode() === 'demo' ? 'demo-secret' : '');
    }

    public static function apiBase(): string
    {
        return rtrim(self::meethour('api_base') ?: 'https://api.meethour.io', '/');
    }

    public static function domain(): string
    {
        return self::meethour('conference_domain') ?: 'meethour.io';
    }

    public static function sdkRelease(): string
    {
        return self::meethour('sdk_release') ?: 'v2.4.6';
    }

    public static function demoUrl(): string
    {
        return self::meethour('demo_token_url') ?: 'https://api.meethour.io/api/v1.2/starter-kits/demo/token';
    }

    public static function hostCode(): string
    {
        return self::setting('host_access_code') ?: (self::mode() === 'demo' ? 'demo' : '');
    }

    public static function timezone(): string
    {
        $tz = self::setting('timezone') ?: 'UTC';
        try {
            return (new DateTimeZone($tz))->getName();
        } catch (Exception) {
            return 'UTC';
        }
    }

    public static function joinEarlyMinutes(): int
    {
        $v = self::setting('join_early_minutes');

        return is_numeric($v) ? (int) $v : 10;
    }

    /** KIT_PUBLIC_URL without the trailing slash, or '' when not set. */
    public static function publicUrl(): string
    {
        return rtrim(self::setting('public_url'), '/');
    }

    // ---- Payments (contract › Use case features › Payments) -------------------------------------------------

    /** "stripe" with STRIPE_SECRET_KEY, else "test" (the Pay button marks it paid, nothing is charged). */
    public static function paymentProvider(): string
    {
        return self::stripeSecret() !== '' ? 'stripe' : 'test';
    }

    public static function stripeSecret(): string
    {
        return trim((string) config('kit.stripe.secret_key'));
    }

    public static function stripeWebhookSecret(): string
    {
        return trim((string) config('kit.stripe.webhook_secret'));
    }

    /**
     * The use case's payment with the .env overrides, or null when it takes no payments.
     *
     * @return array{mode: string, price: ?int, currency: ?string, label: ?string}|null
     */
    public static function payment(): ?array
    {
        $p = self::useCase()['payment'] ?? null;
        if (! is_array($p) || ! in_array($p['mode'] ?? null, ['booking', 'products'], true)) {
            return null;
        }
        if ($p['mode'] === 'products') {
            $first = self::products()[0] ?? null;

            return ['mode' => 'products', 'price' => null, 'currency' => $first['currency'] ?? null, 'label' => null];
        }
        $price = self::setting('price');
        $currency = strtoupper(self::setting('currency'));

        return [
            'mode' => 'booking',
            'price' => ctype_digit($price) && (int) $price > 0 ? (int) $price : max(0, (int) ($p['price'] ?? 0)),
            'currency' => preg_match('/^[A-Z]{3}$/', $currency) ? $currency : strtoupper((string) ($p['currency'] ?? 'USD')),
            'label' => (string) ($p['label'] ?? 'Booking'),
        ];
    }

    /** GET /api/kit/config › payments: { provider, mode, price, currency, label }, or null. */
    public static function payments(): ?array
    {
        $p = self::payment();

        return $p === null ? null : ['provider' => self::paymentProvider(), ...$p];
    }

    /** Paid bookings: a new booking is unpaid until the guest pays. */
    public static function paidBookings(): bool
    {
        return (self::payment()['mode'] ?? null) === 'booking' && self::payment()['price'] > 0;
    }

    /**
     * The products for sale (payment.mode "products"): kit.config.json "products" replaces the use case's list.
     *
     * @return list<array{id: string, name: string, description: string, price: int, currency: string, imageUrl: string}>
     */
    public static function products(): array
    {
        $u = self::useCase();
        if (($u['payment']['mode'] ?? null) !== 'products') {
            return [];
        }
        $own = self::config()['products'] ?? null;
        $list = is_array($own) && array_is_list($own) ? $own : ($u['products'] ?? []);
        $out = [];
        foreach ($list as $p) {
            $id = is_array($p) && is_scalar($p['id'] ?? null) ? trim((string) $p['id']) : '';
            $price = is_array($p) && is_numeric($p['price'] ?? null) ? (int) $p['price'] : 0;
            if ($id === '' || $price <= 0) {
                continue;
            }
            $currency = strtoupper(is_string($p['currency'] ?? null) ? $p['currency'] : '');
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

    private static function setting(string $key): string
    {
        return trim((string) config("kit.$key"));
    }

    private static function meethour(string $key): string
    {
        return trim((string) config("kit.meethour.$key"));
    }

    private static function stripEmpty(array $values): array
    {
        return array_filter($values, fn ($v) => is_array($v) ? count($v) > 0 : ($v !== '' && $v !== null));
    }
}
