<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use Drupal\meethour_kit\Kit\Time;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests the host sign-in: the host code, the kit_host cookie and X-Host-Code.
 *
 * Host endpoints: the kit_host cookie (web) or X-Host-Code (mobile); anything else is 401 { error: "host_auth" }.
 */
#[Group('meethour_kit')]
#[RunTestsInSeparateProcesses]
final class HostAuthTest extends KitKernelTestBase {

  /**
   * Every host route.
   */
  public static function hostRoutes(): array {
    return [
      ['GET', '/api/kit/host/overview'], ['POST', '/api/kit/host/sessions'], ['POST', '/api/kit/host/bookings/b_x/admit'],
      ['POST', '/api/kit/host/sessions/s_x/join'], ['POST', '/api/kit/host/sessions/s_x/observe'], ['GET', '/api/kit/host/contacts'],
      ['GET', '/api/kit/host/recordings'], ['POST', '/api/kit/host/webhook-test'], ['GET', '/api/kit/host/conference'],
      ['POST', '/api/kit/host/conference'], ['POST', '/api/kit/host/conference/reset'], ['GET', '/api/kit/host/unknown'],
    ];
  }

  /**
   * Host routes answer 401 without the host code.
   */
  #[DataProvider('hostRoutes')]
  public function testHostRoutesAnswer401WithoutTheHostCode(string $method, string $uri): void {
    $this->call($method, $uri)->assertStatus(401)->assertExactJson(['error' => 'host_auth', 'message' => 'Sign in with the host code.']);
    $this->call($method, $uri, NULL, ['X-Host-Code' => 'wrong'])->assertStatus(401);
    $this->call($method, $uri, NULL, [], ['kit_host' => 'forged'])->assertStatus(401);
    $this->assertSame([], $this->http->sent());
  }

  /**
   * Login sets an HTTP only same site lax cookie with the hash of the code.
   */
  public function testLoginSetsAnHttpOnlySameSiteLaxCookieWithTheHashOfTheCode(): void {
    $this->postJson('/api/kit/host/login', ['code' => 'nope'])->assertStatus(401)->assertJson(['error' => 'host_auth', 'message' => 'That host code is not right.']);
    $res = $this->postJson('/api/kit/host/login', ['code' => 'demo'])->assertOk()->assertExactJson(['ok' => TRUE]);
    $cookie = (string) $res->cookie('kit_host');
    $value = hash('sha256', 'demo:meethour-kit-host');
    $this->assertStringStartsWith('kit_host=' . $value . ';', $cookie);
    $this->assertSame($this->kit()->hostCookieValue(), $value);
    $this->assertStringContainsStringIgnoringCase('; HttpOnly', $cookie);
    $this->assertStringContainsStringIgnoringCase('; SameSite=Lax', $cookie);
    $this->assertStringContainsStringIgnoringCase('; Path=/', $cookie);
    // 12 hours
    $this->assertStringContainsString('; Max-Age=43200', $cookie);
    // Plain http://localhost
    $this->assertStringNotContainsStringIgnoringCase('Secure', $cookie);
    // Never the code itself.
    $this->assertStringNotContainsString('demo;', $cookie);

    $this->getJson('/api/kit/host/overview', [], ['kit_host' => $value])->assertOk();

    // Behind HTTPS (KIT_PUBLIC_URL https://...) the cookie is Secure.
    $this->env(['KIT_PUBLIC_URL' => 'https://kit.example.com']);
    $this->assertStringContainsStringIgnoringCase('; Secure', (string) $this->postJson('/api/kit/host/login', ['code' => 'demo'])->cookie('kit_host'));
  }

  /**
   * Mobile apps send x host code.
   */
  public function testMobileAppsSendHostCode(): void {
    $this->getJson('/api/kit/host/overview', ['X-Host-Code' => 'demo'])->assertOk();
    $this->env(['HOST_ACCESS_CODE' => 'clinic-2026']);
    $this->getJson('/api/kit/host/overview', ['X-Host-Code' => 'demo'])->assertStatus(401);
    $this->getJson('/api/kit/host/overview', ['X-Host-Code' => 'clinic-2026'])->assertOk();
    // The old code's cookie.
    $this->getJson('/api/kit/host/overview', [], ['kit_host' => hash('sha256', 'demo:meethour-kit-host')])->assertStatus(401);
  }

  /**
   * Logout clears the cookie.
   */
  public function testLogoutClearsTheCookie(): void {
    $cookie = (string) $this->postJson('/api/kit/host/logout')->assertOk()->assertExactJson(['ok' => TRUE])->cookie('kit_host');
    $this->assertStringStartsWith('kit_host=deleted;', $cookie);
    $this->assertStringContainsString('Max-Age=0', $cookie);
  }

  /**
   * The host code is required in live mode.
   */
  public function testTheHostCodeIsRequiredInLiveMode(): void {
    $this->liveMode();
    $this->env(['HOST_ACCESS_CODE' => '']);
    $this->assertSame('', $this->kitConfig()->hostCode());
    $this->postJson('/api/kit/host/login', ['code' => ''])->assertStatus(401)->assertJson(['error' => 'host_auth']);
    $this->postJson('/api/kit/host/login', ['code' => 'demo'])->assertStatus(401);
    $this->getJson('/api/kit/host/overview', ['X-Host-Code' => ''])->assertStatus(401);
    $this->getJson('/api/kit/config')->assertPath('hostCodeHint', NULL)->assertPath('mode', 'live');
  }

  /**
   * Too many sign in tries are refused for a minute.
   */
  public function testTooManySignInTriesAreRefusedForMinute(): void {
    // A still clock: all tries in the same minute.
    $this->travelTo(Time::nowMs());
    for ($i = 0; $i < 30; $i++) {
      $this->postJson('/api/kit/host/login', ['code' => 'wrong'])->assertStatus(401);
    }
    $this->postJson('/api/kit/host/login', ['code' => 'demo'])->assertStatus(429)->assertJson(['error' => 'too_many']);
    // Drupal's flood control forgets the tries after the minute; kernel tests use its in-memory backend, which runs on
    // the real clock, so the minute passing is a clear() here.
    $this->container->get('flood')->clear('meethour_kit.host_login');
    $this->postJson('/api/kit/host/login', ['code' => 'demo'])->assertOk();
  }

  /**
   * The host page renders for a signed in host.
   */
  public function testTheHostPageRendersForSignedInHost(): void {
    $this->get('/host?tab=settings', [], ['kit_host' => $this->kit()->hostCookieValue()])->assertOk()->assertSee('id="host"');
  }

}
