<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Libraries\Clock;
use App\Libraries\Kit;
use App\Models\KitStore;
use Tests\Support\KitTestCase;

/** One test per kit API route: status, JSON shape (contract/kit-api.md) and no caching. */
final class ApiRoutesTest extends KitTestCase
{
    private function book(): array
    {
        return $this->postJson('/api/kit/bookings', ['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()])->assertStatus(201)->json();
    }

    public function test_get_health(): void
    {
        $r = $this->getJson('/api/kit/health')->assertOk()
            ->assertExactJson(['ok' => true, 'mode' => 'demo', 'theme' => 'clinic', 'useCase' => 'telehealth', 'version' => Kit::catalog()['version']]);
        $this->assertSame('no-store', $r->header('Cache-Control'));
        $this->assertStringStartsWith('application/json', (string) $r->header('Content-Type'));
    }

    public function test_get_config(): void
    {
        $r = $this->getJson('/api/kit/config')->assertOk()
            ->assertJson(['mode' => 'demo', 'appName' => 'Clinic', 'conference' => ['domain' => 'meethour.io'], 'hostCodeHint' => 'demo', 'brand' => null, 'timezone' => 'UTC', 'payments' => null])
            ->assertPath('theme.key', 'clinic')->assertPath('theme.photoUrl', 'http://localhost:8080/themes/clinic.jpg')->assertPath('useCase.key', 'telehealth');
        foreach (['theme.colors.primary', 'theme.colors.dark', 'theme.texts.title', 'theme.texts.features', 'useCase.flow', 'useCase.copy', 'useCase.session', 'useCase.conference'] as $path) {
            $this->assertTrue($r->has($path), $path);
        }
        $this->env(['KIT_PUBLIC_URL' => '']);
        $this->getJson('/api/kit/config')->assertPath('theme.photoUrl', 'http://localhost:8080/themes/clinic.jpg'); // the address the request came in on
        $this->send('GET', '/api/kit/config', null, ['Host' => 'kit.example.com'])->assertPath('theme.photoUrl', 'http://kit.example.com/themes/clinic.jpg');
    }

    public function test_get_slots(): void
    {
        $date = $this->nextWeekday();
        $r = $this->getJson("/api/kit/slots?date=$date")->assertOk()->assertJson(['date' => $date, 'timezone' => 'UTC']);
        $this->assertCount(16, $r->json('slots'));
        $this->assertSame(['startsAt', 'available'], array_keys($r->json('slots.0')));
        $this->getJson('/api/kit/slots')->assertStatus(422)->assertJson(['error' => 'invalid_date', 'message' => 'Use a date like 2026-12-30.']);
    }

    public function test_get_sessions(): void
    {
        $this->useCase('classroom');
        $r = $this->getJson('/api/kit/sessions')->assertOk();
        $this->assertCount(3, $r->json('sessions'));
        $this->assertSame(['id', 'title', 'kind', 'startsAt', 'durationMin', 'capacity', 'seatsLeft', 'status', 'hasMeeting'], array_keys($r->json('sessions.0')));
        $this->assertSame('group', $r->json('sessions.0.kind'));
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
        $this->assertMatchesRegularExpression('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/', $r['booking']['createdAt']);
        $this->postJson('/api/kit/bookings', ['name' => '', 'email' => 'x@y.z'])->assertStatus(422)->assertJson(['error' => 'invalid', 'message' => 'Please enter your name.']);
        $this->postJson('/api/kit/bookings', 'not json')->assertStatus(422)->assertJson(['error' => 'invalid']);
    }

    public function test_get_booking(): void
    {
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

    public function test_post_booking_checkin(): void
    {
        $r = $this->book();
        $this->postJson("/api/kit/bookings/{$r['booking']['id']}/checkin", [], ['X-Booking-Token' => $r['guestToken']])->assertOk()->assertPath('booking.status', 'waiting');
        $this->postJson("/api/kit/bookings/{$r['booking']['id']}/checkin", [], ['X-Booking-Token' => 'x'])->assertStatus(404);
    }

    public function test_post_booking_join(): void
    {
        $this->fakeDemo();
        $r = $this->book();
        $url = "/api/kit/bookings/{$r['booking']['id']}/join";
        $this->postJson($url, [], ['X-Booking-Token' => $r['guestToken']])->assertStatus(409)->assertJson(['error' => 'not_admitted']);
        KitStore::update('bookings', $r['booking']['id'], ['status' => 'admitted']);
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

    public function test_post_host_login_and_logout(): void
    {
        $this->assertNotNull($this->postJson('/api/kit/host/login', ['code' => 'demo'])->assertOk()->cookie('kit_host'));
        $this->postJson('/api/kit/host/logout')->assertOk()->assertExactJson(['ok' => true]);
    }

    public function test_get_host_overview(): void
    {
        $r = $this->getJson('/api/kit/host/overview', $this->signHost())->assertOk()->assertJson(['mode' => 'demo', 'events' => [], 'orders' => []]);
        $this->assertCount(1, $r->json('waiting'));
        $this->assertCount(2, $r->json('upcoming'));
        $this->assertNotNull($r->json('waiting.0.booking.status'));
        $this->assertNotNull($r->json('waiting.0.session.title'));
        $this->assertNotNull($r->json('upcoming.0.bookings.0.name'));
    }

    public function test_post_host_sessions(): void
    {
        $start = Clock::iso($this->startOfHourInDays(2));
        $this->postJson('/api/kit/host/sessions', ['title' => 'Extra', 'startsAt' => $start], $this->signHost())->assertStatus(422)
            ->assertJson(['error' => 'invalid', 'message' => 'This kit books sessions from free times instead.']);
        $this->useCase('classroom');
        $this->postJson('/api/kit/host/sessions', ['title' => 'Algebra', 'startsAt' => $start, 'durationMin' => 2, 'capacity' => 99999], $this->signHost())->assertStatus(201)
            ->assertPath('session.title', 'Algebra')->assertPath('session.durationMin', 5)->assertPath('session.capacity', 10000)->assertPath('session.kind', 'group');
        $this->postJson('/api/kit/host/sessions', ['title' => 'Algebra', 'startsAt' => Clock::iso(Clock::nowMs() - 3_600_000)], $this->signHost())->assertStatus(422);
        $this->postJson('/api/kit/host/sessions', ['title' => 'Defaults', 'startsAt' => $start], $this->signHost())->assertStatus(201)
            ->assertPath('session.durationMin', 45)->assertPath('session.capacity', 30);
    }

    public function test_post_host_booking_admit(): void
    {
        $waiting = $this->getJson('/api/kit/host/overview', $this->signHost())->json('waiting.0.booking.id');
        $this->postJson("/api/kit/host/bookings/$waiting/admit", [], $this->signHost())->assertOk()->assertPath('booking.status', 'admitted');
        $this->postJson('/api/kit/host/bookings/b_nope/admit', [], $this->signHost())->assertStatus(404);
    }

    public function test_post_host_session_join(): void
    {
        $this->fakeDemo();
        $session = $this->getJson('/api/kit/host/overview', $this->signHost())->json('upcoming.0.session.id');
        $this->postJson("/api/kit/host/sessions/$session/join", ['name' => 'Dr. Ada'], $this->signHost())->assertOk()
            ->assertPath('join.role', 'host')->assertPath('join.displayName', 'Dr. Ada')->assertPath('join.demo', true);
        $this->assertSame('host', $this->http->last('demo/token')['role']);
        $this->postJson('/api/kit/host/sessions/s_nope/join', [], $this->signHost())->assertStatus(404)->assertJson(['error' => 'not_found']);
    }

    public function test_get_host_contacts(): void
    {
        $r = $this->getJson('/api/kit/host/contacts', $this->signHost())->assertOk()
            ->assertPath('contacts.0', ['id' => 'demo-1', 'name' => 'Jordan Reyes', 'email' => 'jordan@example.com'])->assertPath('contacts.4.email', 'mateo@example.com');
        $this->assertCount(6, $r->json('contacts'));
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
        $this->getJson('/api/webhooks/meethour')->assertStatus(404)->assertJson(['error' => 'not_found']);
    }

    public function test_head_requests_answer_like_get(): void
    {
        $this->send('HEAD', '/api/kit/health')->assertOk();
    }
}
