<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Libraries\Kit;
use Tests\Support\KitTestCase;

/**
 * Tokens by role (contract › Tokens by role): the host (host code) is a moderator, a guest (booking token) a
 * participant, the silent observer a visible guest in demo mode; no host or observer token without the host code; host
 * and guests of a session join the same meeting. The fake demo answer carries context.user.moderator like Meet Hour's.
 */
final class TokensByRoleTest extends KitTestCase
{
    public static function useCases(): array
    {
        // All 18 use cases of the catalog: every flow, the paid, shop, white-label and observer ones.
        return array_map(fn ($k) => [$k], ['telehealth', 'booking', 'classroom', 'webinar', 'support', 'interviews', 'paid-sessions', 'sales-demos', 'town-hall',
            'virtual-tours', 'field-help', 'live-shopping', 'marketplace', 'citizen-services', 'team-meetings', 'fundraising', 'white-label', 'quality-review']);
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('useCases')]
    public function test_host_guest_and_observer_tokens(string $key): void
    {
        $this->useCase($key);
        $this->fakeDemo();
        $u = Kit::useCase();
        $body = ['name' => 'Smoke Test', 'email' => 'smoke@example.com'];
        if ($u['flow'] === 'one_to_one') {
            $body['startsAt'] = $this->firstFreeSlot();
        } elseif ($u['flow'] !== 'queue') {
            $body['sessionId'] = $this->getJson('/api/kit/sessions')->json('sessions.0.id');
        }
        $r = $this->postJson('/api/kit/bookings', $body)->assertStatus(201)->json();
        $id = $r['booking']['id'];
        $sid = $r['session']['id'];
        $token = ['X-Booking-Token' => $r['guestToken']];

        // No host or observer token without the host code.
        $this->postJson("/api/kit/host/sessions/$sid/join")->assertStatus(401);
        $this->postJson("/api/kit/host/sessions/$sid/observe")->assertStatus(401);
        $this->postJson("/api/kit/host/sessions/$sid/join", [], ['X-Host-Code' => 'wrong'])->assertStatus(401);

        if (($u['payment']['mode'] ?? null) === 'booking') {
            $this->postJson("/api/kit/bookings/$id/pay", [], $token)->assertOk();
        }
        if ($u['admit']) {
            $this->postJson("/api/kit/host/bookings/$id/admit", [], $this->signHost())->assertOk();
        }
        $guest = $this->postJson("/api/kit/bookings/$id/join", ['role' => 'host'], $token)->assertOk()->json('join');
        $this->assertSame('guest', $guest['role']);
        $this->assertFalse(self::claims($guest['jwt'])['context']['user']['moderator']);
        $this->assertSame('guest', $this->http->last('demo/token')['role']);

        $host = $this->postJson("/api/kit/host/sessions/$sid/join", [], $this->signHost())->assertOk()->json('join');
        $this->assertSame('host', $host['role']);
        $this->assertTrue(self::claims($host['jwt'])['context']['user']['moderator']);
        $this->assertSame($guest['meetingId'], $host['meetingId']); // the same meeting

        $observe = $this->postJson("/api/kit/host/sessions/$sid/observe", [], $this->signHost());
        if (empty($u['observer'])) {
            $observe->assertStatus(404);
        } else {
            $join = $observe->assertOk()->json('join');
            $this->assertSame('observer', $join['role']);
            $this->assertTrue($join['observerVisible']);
            $this->assertFalse(self::claims($join['jwt'])['context']['user']['moderator']); // demo: a visible guest
            $this->assertSame($guest['meetingId'], $join['meetingId']);
        }
    }
}
