<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Support\Kit;
use Tests\TestCase;

/** One test per kit API route: status, JSON shape (contract/kit-api.md) and no caching. */
class KitApiRoutesTest extends TestCase
{
    private function book(): array
    {
        return $this->postJson('/api/kit/bookings', ['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()])->assertCreated()->json();
    }

    public function test_get_health(): void
    {
        $this->getJson('/api/kit/health')->assertOk()->assertHeader('Cache-Control', 'no-store, private')
            ->assertExactJson(['ok' => true, 'mode' => 'demo', 'theme' => 'clinic', 'useCase' => 'telehealth', 'version' => Kit::catalog()['version']]);
    }

    public function test_get_config(): void
    {
        $this->getJson('/api/kit/config')->assertOk()
            ->assertJsonPath('mode', 'demo')->assertJsonPath('appName', 'Clinic')->assertJsonPath('theme.key', 'clinic')
            ->assertJsonPath('theme.photoUrl', 'http://kit.test/themes/clinic.jpg')->assertJsonPath('useCase.key', 'telehealth')
            ->assertJsonPath('conference', ['domain' => 'meethour.io'])->assertJsonPath('hostCodeHint', 'demo')->assertJsonPath('brand', null)
            ->assertJsonStructure(['theme' => ['colors' => ['primary', 'primary_hover', 'dark', 'accent'], 'texts' => ['title', 'features', 'videofeatures']], 'useCase' => ['flow', 'copy', 'session', 'conference']]);
        config(['kit.public_url' => '']);
        $this->getJson('/api/kit/config')->assertJsonPath('theme.photoUrl', 'http://localhost/themes/clinic.jpg');
    }

    public function test_get_slots(): void
    {
        $date = $this->nextWeekday();
        $this->getJson("/api/kit/slots?date=$date")->assertOk()->assertJsonPath('date', $date)->assertJsonPath('timezone', 'UTC')
            ->assertJsonCount(16, 'slots')->assertJsonStructure(['slots' => [['startsAt', 'available']]]);
        $this->getJson('/api/kit/slots')->assertStatus(422)->assertJson(['error' => 'invalid_date', 'message' => 'Use a date like 2026-12-30.']);
    }

    public function test_get_sessions(): void
    {
        $this->useCase('classroom');
        $this->getJson('/api/kit/sessions')->assertOk()->assertJsonCount(3, 'sessions')
            ->assertJsonStructure(['sessions' => [['id', 'title', 'kind', 'startsAt', 'durationMin', 'capacity', 'seatsLeft', 'status', 'hasMeeting']]])
            ->assertJsonPath('sessions.0.kind', 'group');
    }

    public function test_get_sessions_is_empty_for_one_to_one_kits(): void
    {
        $this->getJson('/api/kit/sessions')->assertOk()->assertExactJson(['sessions' => []]); // they book free times
    }

    public function test_post_bookings(): void
    {
        $r = $this->book();
        $this->assertSame(['booking', 'session', 'guestToken'], array_keys($r));
        $this->assertSame(['id', 'sessionId', 'name', 'email', 'notes', 'status', 'paymentStatus', 'amount', 'currency', 'createdAt', 'updatedAt'], array_keys($r['booking']));
        $this->assertSame('none', $r['booking']['paymentStatus']); // telehealth takes no payments
        $this->assertNull($r['booking']['amount']);
        $this->assertSame('slot', $r['session']['kind']);
        $this->assertSame(0, $r['session']['seatsLeft']);
        $this->assertFalse($r['session']['hasMeeting']);
        $this->assertMatchesRegularExpression('/^[A-Za-z0-9_-]{43,}$/', $r['guestToken']);
        $this->postJson('/api/kit/bookings', ['name' => '', 'email' => 'x@y.z'])->assertStatus(422)->assertJson(['error' => 'invalid', 'message' => 'Please enter your name.']);
        $this->call('POST', '/api/kit/bookings', [], [], [], ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json'], 'not json')
            ->assertStatus(422)->assertJson(['error' => 'invalid']);
    }

    public function test_get_booking(): void
    {
        $r = $this->book();
        $this->getJson("/api/kit/bookings/{$r['booking']['id']}", ['X-Booking-Token' => $r['guestToken']])->assertOk()
            ->assertJsonPath('booking.id', $r['booking']['id'])->assertJsonPath('session.id', $r['session']['id'])->assertJsonMissingPath('booking.tokenHash');
        $this->getJson("/api/kit/bookings/{$r['booking']['id']}?token={$r['guestToken']}")->assertOk();
        $this->getJson("/api/kit/bookings/{$r['booking']['id']}")->assertStatus(404)->assertJson(['error' => 'not_found']);
        $this->getJson('/api/kit/bookings/b_missing', ['X-Booking-Token' => $r['guestToken']])->assertStatus(404);
    }

    public function test_post_booking_checkin(): void
    {
        $r = $this->book();
        $this->postJson("/api/kit/bookings/{$r['booking']['id']}/checkin", [], ['X-Booking-Token' => $r['guestToken']])->assertOk()->assertJsonPath('booking.status', 'waiting');
        $this->postJson("/api/kit/bookings/{$r['booking']['id']}/checkin", [], ['X-Booking-Token' => 'x'])->assertStatus(404);
    }

    public function test_post_booking_join(): void
    {
        $this->fakeDemo();
        $r = $this->book();
        $url = "/api/kit/bookings/{$r['booking']['id']}/join";
        $this->postJson($url, [], ['X-Booking-Token' => $r['guestToken']])->assertStatus(409)->assertJson(['error' => 'not_admitted']);
        Booking::find($r['booking']['id'])->update(['status' => 'admitted']);
        $join = $this->postJson($url, [], ['X-Booking-Token' => $r['guestToken']])->assertOk()->json('join');
        foreach (['domain', 'meetingId', 'jwt', 'passcode', 'apiKey', 'displayName', 'role', 'demo', 'expiresAt', 'scriptUrl', 'conference'] as $key) {
            $this->assertArrayHasKey($key, $join, $key);
        }
        $this->assertSame(['toolbar', 'config', 'featureFlags'], array_keys($join['conference']));
        $this->assertArrayHasKey('tile-view.enabled', $join['conference']['featureFlags']);
        $this->assertArrayNotHasKey('chat.enabled', $join['conference']['featureFlags']);
        $this->assertArrayHasKey('prejoinPageEnabled', $join['conference']['config']);
    }

    public function test_post_host_login_and_logout(): void
    {
        $this->postJson('/api/kit/host/login', ['code' => 'demo'])->assertOk()->assertCookie('kit_host', null, false);
        $this->postJson('/api/kit/host/logout')->assertOk()->assertJson(['ok' => true]);
    }

    public function test_get_host_overview(): void
    {
        $this->getJson('/api/kit/host/overview', $this->signHost())->assertOk()->assertJsonPath('mode', 'demo')
            ->assertJsonCount(1, 'waiting')->assertJsonCount(2, 'upcoming')->assertJsonCount(0, 'events')
            ->assertJsonStructure(['waiting' => [['booking' => ['id', 'status'], 'session' => ['id', 'title']]], 'upcoming' => [['session' => ['id'], 'bookings' => [['id', 'name']]]]]);
    }

    public function test_post_host_sessions(): void
    {
        $start = now()->addDays(2)->startOfHour()->toIso8601ZuluString();
        $this->postJson('/api/kit/host/sessions', ['title' => 'Extra', 'startsAt' => $start], $this->signHost())->assertStatus(422)
            ->assertJson(['error' => 'invalid', 'message' => 'This kit books sessions from free times instead.']);
        $this->useCase('classroom');
        $this->postJson('/api/kit/host/sessions', ['title' => 'Algebra', 'startsAt' => $start, 'durationMin' => 2, 'capacity' => 99999], $this->signHost())->assertCreated()
            ->assertJsonPath('session.title', 'Algebra')->assertJsonPath('session.durationMin', 5)->assertJsonPath('session.capacity', 10000)->assertJsonPath('session.kind', 'group');
        $this->postJson('/api/kit/host/sessions', ['title' => 'Algebra', 'startsAt' => now()->subHour()->toIso8601ZuluString()], $this->signHost())->assertStatus(422);
        $this->postJson('/api/kit/host/sessions', ['title' => 'Defaults', 'startsAt' => $start], $this->signHost())->assertCreated()
            ->assertJsonPath('session.durationMin', 45)->assertJsonPath('session.capacity', 30);
    }

    public function test_post_host_booking_admit(): void
    {
        $waiting = $this->getJson('/api/kit/host/overview', $this->signHost())->json('waiting.0.booking.id');
        $this->postJson("/api/kit/host/bookings/$waiting/admit", [], $this->signHost())->assertOk()->assertJsonPath('booking.status', 'admitted');
        $this->postJson('/api/kit/host/bookings/b_nope/admit', [], $this->signHost())->assertStatus(404);
    }

    public function test_post_host_session_join(): void
    {
        $this->fakeDemo();
        $session = $this->getJson('/api/kit/host/overview', $this->signHost())->json('upcoming.0.session.id');
        $this->postJson("/api/kit/host/sessions/$session/join", ['name' => 'Dr. Ada'], $this->signHost())->assertOk()
            ->assertJsonPath('join.role', 'host')->assertJsonPath('join.displayName', 'Dr. Ada')->assertJsonPath('join.demo', true);
        $this->assertSame('host', $this->sent('demo/token')['role']);
        $this->postJson('/api/kit/host/sessions/s_nope/join', [], $this->signHost())->assertStatus(404)->assertJson(['error' => 'not_found']);
    }

    public function test_get_host_contacts(): void
    {
        $this->getJson('/api/kit/host/contacts', $this->signHost())->assertOk()->assertJsonCount(6, 'contacts')
            ->assertJsonPath('contacts.0', ['id' => 'demo-1', 'name' => 'Jordan Reyes', 'email' => 'jordan@example.com'])
            ->assertJsonPath('contacts.4.email', 'mateo@example.com');
    }

    public function test_get_host_recordings(): void
    {
        $this->getJson('/api/kit/host/recordings', $this->signHost())->assertOk()->assertExactJson(['recordings' => []]);
    }

    public function test_unknown_routes_answer_404_json(): void
    {
        $this->getJson('/api/kit/nope')->assertStatus(404)->assertExactJson(['error' => 'not_found', 'message' => 'No such kit API route.']);
        $this->getJson('/api/kit/bookings')->assertStatus(404)->assertJson(['error' => 'not_found']);
        $this->postJson('/api/kit/health')->assertStatus(404)->assertJson(['error' => 'not_found']);
        $this->getJson('/api/kit/host/nope', $this->signHost())->assertStatus(404)->assertJson(['error' => 'not_found']);
    }
}
