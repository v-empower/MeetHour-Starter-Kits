<?php

declare(strict_types=1);

namespace Tests;

use MeetHour\StarterKit\Http\HttpUnreachable;
use MeetHour\StarterKit\Http\WpHttp;
use MeetHour\StarterKit\Kit;
use MeetHour\StarterKit\Plugin;

/**
 * The WordPress side: the plugin's hooks, its rewrite rules for exactly the contract's paths, which requests it
 * answers (and which it leaves to WordPress), activation, and outgoing HTTP through the WordPress HTTP API.
 */
final class PluginTest extends TestCase
{
    private array $globals = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->globals = [$_SERVER, $_GET, $_COOKIE];
    }

    protected function tearDown(): void
    {
        [$_SERVER, $_GET, $_COOKIE] = $this->globals;
        parent::tearDown();
    }

    private function boot(): string
    {
        $file = Kit::$base.'/meethour-starter-kit.php';
        Plugin::boot($file);

        return $file;
    }

    /** A request as WordPress parsed it: the path (no leading slash) and the query variables. */
    private static function wp(string $request, array $queryVars = []): \WP
    {
        $wp = new \WP();
        $wp->request = $request;
        $wp->query_vars = $queryVars;

        return $wp;
    }

    /** What WordPress does with the plugin's rules: the first rule whose regex matches the path (an empty path: "$"). */
    private static function match(string $path): ?string
    {
        if ($path === '') {
            return \WpStub::$rules['$'] ?? null;
        }
        foreach (\WpStub::$rules as $regex => $query) {
            if ($regex !== '$' && preg_match('#^'.$regex.'#', $path)) {
                return $query;
            }
        }

        return null;
    }

    public function test_boot_hooks_into_wordpress(): void
    {
        $file = $this->boot();
        $this->assertSame([[Plugin::class, 'add_rewrite_rules']], \WpStub::$actions['init']);
        $this->assertSame([[Plugin::class, 'parse_request']], \WpStub::$actions['parse_request']);
        $this->assertSame(['foo', 'meethour_kit'], apply_filters('query_vars', ['foo']));
        $this->assertArrayHasKey($file, \WpStub::$activation);
        $this->assertArrayHasKey($file, \WpStub::$deactivation);
        $this->assertSame(dirname($file), Kit::$base);
        $links = apply_filters('plugin_action_links_meethour-starter-kit/meethour-starter-kit.php', []);
        $this->assertSame(['<a href="http://localhost:8000/host">Host dashboard</a>'], $links);
    }

    public function test_rewrite_rules_cover_the_kit_paths_and_nothing_else(): void
    {
        $this->boot();
        do_action('init');
        foreach (['api/kit/health', 'api/kit/bookings/b_1/join', 'api/kit/host/overview'] as $path) {
            $this->assertSame('index.php?meethour_kit=api', self::match($path), $path);
        }
        $this->assertSame('index.php?meethour_kit=webhook', self::match('api/webhooks/meethour'));
        $this->assertSame('index.php?meethour_kit=webhook', self::match('api/webhooks/stripe'));
        foreach (['book', 'book/', 'visit/b_1', 'visit/b_1/waiting', 'host', 'host/session/s_1/observe'] as $path) {
            $this->assertSame('index.php?meethour_kit=page', self::match($path), $path);
        }
        $this->assertSame('index.php?meethour_kit=photo', self::match('themes/clinic.jpg'));
        $this->assertSame('index.php?meethour_kit=home', self::match(''));
        foreach (['wp-json/wp/v2/posts', 'hello-world', 'booking-terms', 'hosting', 'api/other', 'themes/x.png', 'sample-page/book'] as $path) {
            $this->assertNull(self::match($path), $path);
        }
    }

    public function test_rules_are_written_once_per_rules_version(): void
    {
        $this->boot();
        do_action('init');
        do_action('init');
        $this->assertSame(1, \WpStub::$flushes);
        $this->assertSame(Plugin::RULES_VERSION, get_option(Plugin::RULES_OPTION));
        update_option(Plugin::RULES_OPTION, 'an older version');
        do_action('init');
        $this->assertSame(2, \WpStub::$flushes);
    }

    public function test_activation_writes_the_rules_and_deactivation_drops_them(): void
    {
        $file = $this->boot();
        (\WpStub::$activation[$file])();
        $this->assertSame(1, \WpStub::$flushes);
        $this->assertArrayHasKey('api/kit(/.*)?$', \WpStub::$rules);
        update_option('rewrite_rules', ['x' => 'y']);
        (\WpStub::$deactivation[$file])();
        $this->assertFalse(get_option('rewrite_rules'));
        $this->assertFalse(get_option(Plugin::RULES_OPTION));
    }

    public function test_the_plugin_answers_its_own_paths_and_leaves_the_rest_to_wordpress(): void
    {
        $_SERVER = ['REQUEST_METHOD' => 'GET', 'REQUEST_URI' => '/api/kit/health', 'HTTP_HOST' => 'localhost:8000', 'SERVER_PORT' => '8000'];
        $_GET = $_COOKIE = [];
        $res = Plugin::handle(self::wp('api/kit/health', ['meethour_kit' => 'api']));
        $this->assertNotNull($res);
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => true, 'mode' => 'demo', 'theme' => 'clinic', 'useCase' => 'telehealth', 'version' => Kit::catalog()['version']], $res->data());

        $this->assertNull(Plugin::handle(self::wp('hello-world', ['name' => 'hello-world'])));
        $this->assertNull(Plugin::handle(self::wp('wp-json/wp/v2/posts')));
    }

    public function test_the_front_page_is_the_kit_home_except_for_wordpress_query_links(): void
    {
        $_SERVER = ['REQUEST_METHOD' => 'GET', 'REQUEST_URI' => '/?order=o_1', 'HTTP_HOST' => 'localhost:8000', 'SERVER_PORT' => '8000'];
        $_GET = ['order' => 'o_1'];
        $_COOKIE = [];
        $home = Plugin::handle(self::wp('', ['meethour_kit' => 'home', 'order' => 'o_1'])); // the kit's own ?order= return link
        $this->assertNotNull($home);
        $this->assertSame(200, $home->status);
        $this->assertStringContainsString(esc_html(Kit::theme()['texts']['text1']), $home->body);
        // Before the rules are written the front page is still the kit's.
        $this->assertNotNull(Plugin::handle(self::wp('')));
        foreach ([['p' => '5'], ['page_id' => '2', 'preview' => 'true'], ['rest_route' => '/wp/v2/posts'], ['feed' => 'rss2'], ['s' => 'video']] as $vars) {
            $this->assertNull(Plugin::handle(self::wp('', ['meethour_kit' => 'home', ...$vars])), json_encode($vars));
        }
    }

    public function test_request_values_are_unslashed_like_wordpress_expects(): void
    {
        $_SERVER = ['REQUEST_METHOD' => 'GET', 'REQUEST_URI' => '/api/kit/slots?date=2026', 'HTTP_X_BOOKING_TOKEN' => "a\\'b", 'HTTP_HOST' => 'localhost:8000'];
        $_GET = ['date' => "x\\'y"];
        $_COOKIE = ['kit_host' => "c\\'d"];
        $request = \MeetHour\StarterKit\Http\Request::fromGlobals();
        $this->assertSame('/api/kit/slots', $request->path);
        $this->assertSame("x'y", $request->query('date'));
        $this->assertSame("a'b", $request->header('X-Booking-Token'));
        $this->assertSame("c'd", $request->cookie('kit_host'));
    }

    public function test_the_theme_photo_is_served_at_the_catalog_path(): void
    {
        $res = $this->get('/themes/clinic.jpg');
        $res->assertOk();
        $this->assertSame('image/jpeg', $res->header('Content-Type'));
        $this->assertSame((string) file_get_contents(Kit::$base.'/themes/clinic.jpg'), $res->body());
        $this->get('/themes/nope.jpg')->assertStatus(404);
        $this->get('/themes/..%2Fkit.config.jpg')->assertStatus(404);
    }

    public function test_outgoing_http_goes_through_the_wordpress_http_api(): void
    {
        $seen = null;
        \WpStub::$http = function (string $url, array $args) use (&$seen) {
            $seen = [$url, $args];

            return ['response' => ['code' => 201], 'body' => '{"ok":true}'];
        };
        $res = (new WpHttp())->send('post', 'https://api.meethour.io/oauth/token', ['Content-Type' => 'application/json'], '{"a":1}', ['timeout' => 7, 'verify' => false]);
        $this->assertSame(201, $res->status);
        $this->assertSame(['ok' => true], $res->json());
        $this->assertSame('https://api.meethour.io/oauth/token', $seen[0]);
        $this->assertSame(['method' => 'POST', 'headers' => ['Content-Type' => 'application/json'], 'timeout' => 7, 'redirection' => 0, 'sslverify' => false, 'body' => '{"a":1}'], $seen[1]);

        \WpStub::$http = fn () => new \WP_Error('http_request_failed', 'cURL error 7: refused');
        $this->expectException(HttpUnreachable::class);
        $this->expectExceptionMessage('cURL error 7: refused');
        (new WpHttp())->send('GET', 'https://api.stripe.com/v1/checkout/sessions/cs_1');
    }
}
