<?php

declare(strict_types=1);

namespace Tests;

use MeetHour\StarterKit\Kit;
use MeetHour\StarterKit\KitService;
use PHPUnit\Framework\Attributes\DataProvider;

/** Host endpoints: the kit_host cookie (web) or X-Host-Code (mobile); anything else is 401 { error: "host_auth" }. */
final class HostAuthTest extends TestCase
{
    public static function hostRoutes(): array
    {
        return [
            ['GET', '/api/kit/host/overview'], ['POST', '/api/kit/host/sessions'], ['POST', '/api/kit/host/bookings/b_x/admit'],
            ['POST', '/api/kit/host/sessions/s_x/join'], ['POST', '/api/kit/host/sessions/s_x/observe'], ['GET', '/api/kit/host/contacts'],
            ['GET', '/api/kit/host/recordings'], ['POST', '/api/kit/host/webhook-test'], ['GET', '/api/kit/host/conference'],
            ['POST', '/api/kit/host/conference'], ['POST', '/api/kit/host/conference/reset'], ['GET', '/api/kit/host/unknown'],
        ];
    }

    #[DataProvider('hostRoutes')]
    public function test_host_routes_answer_401_without_the_host_code(string $method, string $uri): void
    {
        $this->call($method, $uri)->assertStatus(401)->assertExactJson(['error' => 'host_auth', 'message' => 'Sign in with the host code.']);
        $this->call($method, $uri, null, ['X-Host-Code' => 'wrong'])->assertStatus(401);
        $this->call($method, $uri, null, [], ['kit_host' => 'forged'])->assertStatus(401);
        $this->assertSame([], $this->http->sent);
    }

    public function test_login_sets_an_http_only_same_site_lax_cookie_with_the_hash_of_the_code(): void
    {
        $this->postJson('/api/kit/host/login', ['code' => 'nope'])->assertStatus(401)->assertJson(['error' => 'host_auth', 'message' => 'That host code is not right.']);
        $res = $this->postJson('/api/kit/host/login', ['code' => 'demo'])->assertOk()->assertExactJson(['ok' => true]);
        $cookie = (string) $res->cookie('kit_host');
        $value = hash('sha256', 'demo:meethour-kit-host');
        $this->assertStringStartsWith('kit_host='.$value.';', $cookie);
        $this->assertSame(KitService::hostCookieValue(), $value);
        $this->assertStringContainsString('; HttpOnly', $cookie);
        $this->assertStringContainsString('; SameSite=Lax', $cookie);
        $this->assertStringContainsString('; Path=/', $cookie);
        $this->assertStringContainsString('; Max-Age=43200', $cookie); // 12 hours
        $this->assertStringNotContainsString('Secure', $cookie); // plain http://localhost
        $this->assertStringNotContainsString('demo;', $cookie); // never the code itself

        $this->getJson('/api/kit/host/overview', [], ['kit_host' => $value])->assertOk();

        // Behind HTTPS (KIT_PUBLIC_URL https://...) the cookie is Secure.
        $this->env(['KIT_PUBLIC_URL' => 'https://kit.example.com']);
        $this->assertStringContainsString('; Secure', (string) $this->postJson('/api/kit/host/login', ['code' => 'demo'])->cookie('kit_host'));
    }

    public function test_mobile_apps_send_x_host_code(): void
    {
        $this->getJson('/api/kit/host/overview', ['X-Host-Code' => 'demo'])->assertOk();
        $this->env(['HOST_ACCESS_CODE' => 'clinic-2026']);
        $this->getJson('/api/kit/host/overview', ['X-Host-Code' => 'demo'])->assertStatus(401);
        $this->getJson('/api/kit/host/overview', ['X-Host-Code' => 'clinic-2026'])->assertOk();
        $this->getJson('/api/kit/host/overview', [], ['kit_host' => hash('sha256', 'demo:meethour-kit-host')])->assertStatus(401); // the old code's cookie
    }

    public function test_logout_clears_the_cookie(): void
    {
        $cookie = (string) $this->postJson('/api/kit/host/logout')->assertOk()->assertExactJson(['ok' => true])->cookie('kit_host');
        $this->assertStringContainsString('Max-Age=0', $cookie);
        $this->assertStringContainsString('Expires=Thu, 01 Jan 1970', $cookie);
    }

    public function test_the_host_code_is_required_in_live_mode(): void
    {
        $this->liveMode();
        $this->env(['HOST_ACCESS_CODE' => '']);
        $this->assertSame('', Kit::hostCode());
        $this->postJson('/api/kit/host/login', ['code' => ''])->assertStatus(401)->assertJson(['error' => 'host_auth']);
        $this->postJson('/api/kit/host/login', ['code' => 'demo'])->assertStatus(401);
        $this->getJson('/api/kit/host/overview', ['X-Host-Code' => ''])->assertStatus(401);
        $this->getJson('/api/kit/config')->assertPath('hostCodeHint', null)->assertPath('mode', 'live');
    }

    public function test_too_many_sign_in_tries_are_refused_for_a_minute(): void
    {
        $this->travelTo(\MeetHour\StarterKit\Time::nowMs()); // a still clock: all tries in the same minute
        for ($i = 0; $i < 30; $i++) {
            $this->postJson('/api/kit/host/login', ['code' => 'wrong'])->assertStatus(401);
        }
        $this->postJson('/api/kit/host/login', ['code' => 'demo'])->assertStatus(429)->assertJson(['error' => 'too_many']);
        $this->travelTo(\MeetHour\StarterKit\Time::nowMs() + 61_000);
        $this->postJson('/api/kit/host/login', ['code' => 'demo'])->assertOk();
    }

    public function test_the_host_page_renders_for_a_signed_in_host(): void
    {
        $this->get('/host?tab=settings', [], ['kit_host' => KitService::hostCookieValue()])->assertOk()->assertSee('id="host"');
    }
}
