<?php

namespace Tests\Feature;

use App\Support\Kit;
use App\Support\KitService;
use Inertia\Testing\AssertableInertia as Page;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/** Host endpoints: the kit_host cookie (web) or X-Host-Code (mobile); anything else is 401 { error: "host_auth" }. */
class HostAuthTest extends TestCase
{
    public static function hostRoutes(): array
    {
        return [
            ['GET', '/api/kit/host/overview'], ['POST', '/api/kit/host/sessions'], ['POST', '/api/kit/host/bookings/b_x/admit'],
            ['POST', '/api/kit/host/sessions/s_x/join'], ['GET', '/api/kit/host/contacts'], ['GET', '/api/kit/host/recordings'],
            ['POST', '/api/kit/host/webhook-test'], ['GET', '/api/kit/host/conference'], ['POST', '/api/kit/host/conference'],
            ['POST', '/api/kit/host/conference/reset'], ['GET', '/api/kit/host/unknown'],
        ];
    }

    #[DataProvider('hostRoutes')]
    public function test_host_routes_answer_401_without_the_host_code(string $method, string $uri): void
    {
        $this->json($method, $uri)->assertStatus(401)->assertExactJson(['error' => 'host_auth', 'message' => 'Sign in with the host code.']);
        $this->json($method, $uri, [], ['X-Host-Code' => 'wrong'])->assertStatus(401);
        $this->withCredentials()->withUnencryptedCookie('kit_host', 'forged')->json($method, $uri)->assertStatus(401);
    }

    public function test_login_sets_an_http_only_same_site_lax_cookie_with_the_hash_of_the_code(): void
    {
        $this->postJson('/api/kit/host/login', ['code' => 'nope'])->assertStatus(401)->assertJson(['error' => 'host_auth', 'message' => 'That host code is not right.']);
        $res = $this->postJson('/api/kit/host/login', ['code' => 'demo'])->assertOk()->assertExactJson(['ok' => true]);
        $cookie = collect($res->headers->getCookies())->firstWhere(fn ($c) => $c->getName() === 'kit_host');
        $this->assertNotNull($cookie);
        $this->assertSame(hash('sha256', 'demo:meethour-kit-host'), $cookie->getValue());
        $this->assertSame(KitService::hostCookieValue(), $cookie->getValue());
        $this->assertTrue($cookie->isHttpOnly());
        $this->assertSame('lax', strtolower((string) $cookie->getSameSite()));
        $this->assertSame('/', $cookie->getPath());
        $this->assertGreaterThan(time() + 11 * 3600, $cookie->getExpiresTime());

        $this->withCredentials()->withUnencryptedCookie('kit_host', $cookie->getValue())->getJson('/api/kit/host/overview')->assertOk()->assertJsonStructure(['waiting', 'upcoming', 'events', 'mode']);
    }

    public function test_mobile_apps_send_x_host_code(): void
    {
        $this->getJson('/api/kit/host/overview', ['X-Host-Code' => 'demo'])->assertOk();
        config(['kit.host_access_code' => 'clinic-2026']);
        $this->getJson('/api/kit/host/overview', ['X-Host-Code' => 'demo'])->assertStatus(401);
        $this->getJson('/api/kit/host/overview', ['X-Host-Code' => 'clinic-2026'])->assertOk();
        $this->withCredentials()->withUnencryptedCookie('kit_host', hash('sha256', 'demo:meethour-kit-host'))->getJson('/api/kit/host/overview')->assertStatus(401); // old code's cookie
    }

    public function test_logout_clears_the_cookie(): void
    {
        $res = $this->postJson('/api/kit/host/logout')->assertOk()->assertExactJson(['ok' => true]);
        $cookie = collect($res->headers->getCookies())->firstWhere(fn ($c) => $c->getName() === 'kit_host');
        $this->assertNotNull($cookie);
        $this->assertLessThan(time(), $cookie->getExpiresTime());
    }

    public function test_the_host_page_reads_the_raw_cookie_like_the_api(): void
    {
        $this->withUnencryptedCookie('kit_host', KitService::hostCookieValue())->get('/host?tab=settings')->assertOk()
            ->assertInertia(fn (Page $p) => $p->component('Host')->where('tab', 'settings'));
        $this->assertSame('demo', Kit::hostCode());
    }
}
