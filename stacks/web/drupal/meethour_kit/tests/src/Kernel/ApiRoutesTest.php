<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use Drupal\meethour_kit\Kit\Time;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests every kit API route: status codes and JSON shapes.
 *
 * One test per kit API route: status, JSON shape (contract/kit-api.md) and no caching.
 */
#[Group('meethour_kit')]
#[RunTestsInSeparateProcesses]
final class ApiRoutesTest extends KitKernelTestBase {

  /**
   * A booking of the telehealth kit.
   */
  private function book(): array {
    return $this->postJson('/api/kit/bookings', ['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()])->assertStatus(201)->json();
  }

  /**
   * Get health.
   */
  public function testGetHealth(): void {
    $r = $this->getJson('/api/kit/health')->assertOk()
      ->assertExactJson(['ok' => TRUE, 'mode' => 'demo', 'theme' => 'clinic', 'useCase' => 'telehealth', 'version' => $this->kitConfig()->catalog()['version']]);
    $this->assertStringContainsString('no-store', (string) $r->header('Cache-Control'));
    $this->assertSame('application/json', $r->header('Content-Type'));
  }

  /**
   * Get config.
   */
  public function testGetConfig(): void {
    $r = $this->getJson('/api/kit/config')->assertOk()
      ->assertJson(['mode' => 'demo', 'appName' => 'Clinic', 'conference' => ['domain' => 'meethour.io'], 'hostCodeHint' => 'demo', 'brand' => NULL, 'timezone' => 'UTC', 'payments' => NULL])
      ->assertPath('theme.key', 'clinic')->assertPath('theme.photoUrl', 'http://localhost:8080/themes/clinic.jpg')->assertPath('useCase.key', 'telehealth');
    foreach (['theme.colors.primary', 'theme.colors.dark', 'theme.texts.title', 'theme.texts.features', 'useCase.flow', 'useCase.copy', 'useCase.session', 'useCase.conference'] as $path) {
      $this->assertTrue($r->has($path), $path);
    }
    $this->env(['KIT_PUBLIC_URL' => '']);
    // The address the request came in on.
    $this->getJson('/api/kit/config')->assertPath('theme.photoUrl', 'http://localhost:8080/themes/clinic.jpg');
    $this->call('GET', '/api/kit/config', NULL, ['Host' => 'kit.example.com'])->assertPath('theme.photoUrl', 'http://kit.example.com/themes/clinic.jpg');
  }

  /**
   * Get slots.
   */
  public function testGetSlots(): void {
    $date = $this->nextWeekday();
    $r = $this->getJson("/api/kit/slots?date=$date")->assertOk()->assertJson(['date' => $date, 'timezone' => 'UTC']);
    $this->assertCount(16, $r->json('slots'));
    $this->assertSame(['startsAt', 'available'], array_keys($r->json('slots.0')));
    $this->getJson('/api/kit/slots')->assertStatus(422)->assertJson(['error' => 'invalid_date', 'message' => 'Use a date like 2026-12-30.']);
  }

  /**
   * Get sessions.
   */
  public function testGetSessions(): void {
    $this->useCase('classroom');
    $r = $this->getJson('/api/kit/sessions')->assertOk();
    $this->assertCount(3, $r->json('sessions'));
    $this->assertSame(['id', 'title', 'kind', 'startsAt', 'durationMin', 'capacity', 'seatsLeft', 'status', 'hasMeeting'], array_keys($r->json('sessions.0')));
    $this->assertSame('group', $r->json('sessions.0.kind'));
  }

  /**
   * Get sessions is empty for one to one kits.
   */
  public function testGetSessionsIsEmptyForOneToOneKits(): void {
    // They book free times.
    $this->getJson('/api/kit/sessions')->assertOk()->assertExactJson(['sessions' => []]);
  }

  /**
   * Post bookings.
   */
  public function testPostBookings(): void {
    $r = $this->book();
    $this->assertSame(['booking', 'session', 'guestToken'], array_keys($r));
    $this->assertSame(['id', 'sessionId', 'name', 'email', 'notes', 'status', 'paymentStatus', 'amount', 'currency', 'createdAt', 'updatedAt'], array_keys($r['booking']));
    // Telehealth takes no payments.
    $this->assertSame('none', $r['booking']['paymentStatus']);
    $this->assertNull($r['booking']['amount']);
    $this->assertSame('slot', $r['session']['kind']);
    $this->assertSame(0, $r['session']['seatsLeft']);
    $this->assertFalse($r['session']['hasMeeting']);
    $this->assertMatchesRegularExpression('/^[A-Za-z0-9_-]{43,}$/', $r['guestToken']);
    $this->assertMatchesRegularExpression('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/', $r['booking']['createdAt']);
    $this->postJson('/api/kit/bookings', ['name' => '', 'email' => 'x@y.z'])->assertStatus(422)->assertJson(['error' => 'invalid', 'message' => 'Please enter your name.']);
    $this->postJson('/api/kit/bookings', 'not json')->assertStatus(422)->assertJson(['error' => 'invalid']);
  }

  /**
   * Get booking.
   */
  public function testGetBooking(): void {
    $r = $this->book();
    $id = $r['booking']['id'];
    $res = $this->getJson("/api/kit/bookings/$id", ['X-Booking-Token' => $r['guestToken']])->assertOk()
      ->assertPath('booking.id', $id)->assertPath('session.id', $r['session']['id']);
    $this->assertFalse($res->has('booking.tokenHash'));
    $this->assertStringNotContainsString('token_hash', $res->body());
    $this->getJson("/api/kit/bookings/$id?token={$r['guestToken']}")->assertOk();
    $this->getJson("/api/kit/bookings/$id")->assertStatus(404)->assertJson(['error' => 'not_found']);
    $this->getJson('/api/kit/bookings/b_missing', ['X-Booking-Token' => $r['guestToken']])->assertStatus(404);
  }

  /**
   * Post booking checkin.
   */
  public function testPostBookingCheckin(): void {
    $r = $this->book();
    $this->postJson("/api/kit/bookings/{$r['booking']['id']}/checkin", [], ['X-Booking-Token' => $r['guestToken']])->assertOk()->assertPath('booking.status', 'waiting');
    $this->postJson("/api/kit/bookings/{$r['booking']['id']}/checkin", [], ['X-Booking-Token' => 'x'])->assertStatus(404);
  }

  /**
   * Post booking join.
   */
  public function testPostBookingJoin(): void {
    $this->fakeDemo();
    $r = $this->book();
    $url = "/api/kit/bookings/{$r['booking']['id']}/join";
    $this->postJson($url, [], ['X-Booking-Token' => $r['guestToken']])->assertStatus(409)->assertJson(['error' => 'not_admitted']);
    $this->store()->update('meethour_kit_bookings', ['status' => 'admitted'], ['id' => $r['booking']['id']]);
    $join = $this->postJson($url, [], ['X-Booking-Token' => $r['guestToken']])->assertOk()->json('join');
    foreach (['domain', 'meetingId', 'jwt', 'passcode', 'apiKey', 'displayName', 'role', 'demo', 'expiresAt', 'scriptUrl', 'apiBase', 'conference', 'joinUrl'] as $key) {
      $this->assertArrayHasKey($key, $join, $key);
    }
    $this->assertSame(['toolbar', 'config', 'featureFlags'], array_keys($join['conference']));
    $this->assertArrayHasKey('tile-view.enabled', $join['conference']['featureFlags']);
    $this->assertArrayNotHasKey('chat.enabled', $join['conference']['featureFlags']);
    $this->assertArrayHasKey('prejoinPageEnabled', $join['conference']['config']);
    $this->assertSame('https://meethour.io/MH26123099?pcode=pass1234&mt=' . $join['jwt'], $join['joinUrl']);
  }

  /**
   * Post host login and logout.
   */
  public function testPostHostLoginAndLogout(): void {
    $this->assertNotNull($this->postJson('/api/kit/host/login', ['code' => 'demo'])->assertOk()->cookie('kit_host'));
    $this->postJson('/api/kit/host/logout')->assertOk()->assertExactJson(['ok' => TRUE]);
  }

  /**
   * Get host overview.
   */
  public function testGetHostOverview(): void {
    $r = $this->getJson('/api/kit/host/overview', $this->signHost())->assertOk()->assertJson(['mode' => 'demo', 'events' => [], 'orders' => []]);
    $this->assertCount(1, $r->json('waiting'));
    $this->assertCount(2, $r->json('upcoming'));
    $this->assertNotNull($r->json('waiting.0.booking.status'));
    $this->assertNotNull($r->json('waiting.0.session.title'));
    $this->assertNotNull($r->json('upcoming.0.bookings.0.name'));
  }

  /**
   * Post host sessions.
   */
  public function testPostHostSessions(): void {
    $start = Time::iso($this->startOfHourInDays(2));
    $this->postJson('/api/kit/host/sessions', ['title' => 'Extra', 'startsAt' => $start], $this->signHost())->assertStatus(422)
      ->assertJson(['error' => 'invalid', 'message' => 'This kit books sessions from free times instead.']);
    $this->useCase('classroom');
    $this->postJson('/api/kit/host/sessions', ['title' => 'Algebra', 'startsAt' => $start, 'durationMin' => 2, 'capacity' => 99999], $this->signHost())->assertStatus(201)
      ->assertPath('session.title', 'Algebra')->assertPath('session.durationMin', 5)->assertPath('session.capacity', 10000)->assertPath('session.kind', 'group');
    $this->postJson('/api/kit/host/sessions', ['title' => 'Algebra', 'startsAt' => Time::iso(Time::nowMs() - 3_600_000)], $this->signHost())->assertStatus(422);
    $this->postJson('/api/kit/host/sessions', ['title' => 'Defaults', 'startsAt' => $start], $this->signHost())->assertStatus(201)
      ->assertPath('session.durationMin', 45)->assertPath('session.capacity', 30);
  }

  /**
   * Post host booking admit.
   */
  public function testPostHostBookingAdmit(): void {
    $waiting = $this->getJson('/api/kit/host/overview', $this->signHost())->json('waiting.0.booking.id');
    $this->postJson("/api/kit/host/bookings/$waiting/admit", [], $this->signHost())->assertOk()->assertPath('booking.status', 'admitted');
    $this->postJson('/api/kit/host/bookings/b_nope/admit', [], $this->signHost())->assertStatus(404);
  }

  /**
   * Post host session join.
   */
  public function testPostHostSessionJoin(): void {
    $this->fakeDemo();
    $session = $this->getJson('/api/kit/host/overview', $this->signHost())->json('upcoming.0.session.id');
    $this->postJson("/api/kit/host/sessions/$session/join", ['name' => 'Dr. Ada'], $this->signHost())->assertOk()
      ->assertPath('join.role', 'host')->assertPath('join.displayName', 'Dr. Ada')->assertPath('join.demo', TRUE);
    $this->assertSame('host', $this->http->last('demo/token')['role']);
    $this->postJson('/api/kit/host/sessions/s_nope/join', [], $this->signHost())->assertStatus(404)->assertJson(['error' => 'not_found']);
  }

  /**
   * Get host contacts.
   */
  public function testGetHostContacts(): void {
    $r = $this->getJson('/api/kit/host/contacts', $this->signHost())->assertOk()
      ->assertPath('contacts.0', ['id' => 'demo-1', 'name' => 'Jordan Reyes', 'email' => 'jordan@example.com'])->assertPath('contacts.4.email', 'mateo@example.com');
    $this->assertCount(6, $r->json('contacts'));
  }

  /**
   * Get host recordings.
   */
  public function testGetHostRecordings(): void {
    $this->getJson('/api/kit/host/recordings', $this->signHost())->assertOk()->assertExactJson(['recordings' => []]);
  }

  /**
   * Unknown routes answer 404 JSON.
   */
  public function testUnknownRoutesAnswer404Json(): void {
    $this->getJson('/api/kit/nope')->assertStatus(404)->assertExactJson(['error' => 'not_found', 'message' => 'No such kit API route.']);
    $this->getJson('/api/kit/bookings')->assertStatus(404)->assertJson(['error' => 'not_found']);
    $this->postJson('/api/kit/health')->assertStatus(404)->assertJson(['error' => 'not_found']);
    $this->getJson('/api/kit/host/nope', $this->signHost())->assertStatus(404)->assertJson(['error' => 'not_found']);
    $this->getJson('/api/webhooks/meethour')->assertStatus(404)->assertJson(['error' => 'not_found']);
  }

  /**
   * Head requests answer like get.
   */
  public function testHeadRequestsAnswerLikeGet(): void {
    $this->call('HEAD', '/api/kit/health')->assertOk();
  }

}
