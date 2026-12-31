<?php

declare(strict_types=1);

namespace Tests;

use MeetHour\StarterKit\Http\HttpUnreachable;
use MeetHour\StarterKit\Store;
use MeetHour\StarterKit\Time;

/** POST /api/webhooks/meethour: X-Signature = hex HMAC-SHA256 of the raw body; nothing is stored without it. */
final class WebhookTest extends TestCase
{
    private function deliver(string $body, ?string $signature): TestResponse
    {
        return $this->postJson('/api/webhooks/meethour', $body, $signature === null ? [] : ['X-Signature' => $signature]);
    }

    private static function events(): int
    {
        return (int) Store::value('SELECT COUNT(*) FROM webhook_events');
    }

    public function test_accepts_only_correctly_signed_bodies(): void
    {
        $body = (string) json_encode(['event_type' => 'join_meeting', 'event_id' => 'e1', 'timestamp' => 1767088800, 'data' => ['meeting_id' => 'X']]);
        $this->deliver($body, 'bad')->assertStatus(401)->assertJson(['error' => 'bad_signature']);
        $this->deliver($body, null)->assertStatus(401);
        $this->deliver($body, $this->signature($body, 'another-secret'))->assertStatus(401);
        $this->assertSame(0, self::events());
        $this->deliver($body, strtoupper($this->signature($body)))->assertOk()->assertExactJson(['ok' => true]);
        $event = $this->getJson('/api/kit/host/overview', $this->signHost())->json('events.0');
        $this->assertSame(['id' => 'e1', 'type' => 'join_meeting', 'meetingId' => 'X', 'verified' => true], array_intersect_key($event, array_flip(['id', 'type', 'meetingId', 'verified'])));
        $this->assertSame(['meeting_id' => 'X'], $event['data']);
    }

    public function test_the_signature_is_over_the_raw_body(): void
    {
        $body = '{"event_type":"exit_meeting","data":{"room":"R1"}}';
        $reformatted = (string) json_encode(json_decode($body)); // same JSON, other bytes
        $this->deliver($reformatted."\n", $this->signature($body))->assertStatus(401);
        $this->deliver($body, $this->signature($body))->assertOk();
        $row = Store::one('SELECT * FROM webhook_events');
        $this->assertSame('R1', $row['meeting_id']);
        $this->assertSame('exit_meeting', $row['type']);
    }

    public function test_join_meeting_marks_the_matching_session_live(): void
    {
        Store::insert('sessions', ['id' => 's_live', 'title' => 'T', 'kind' => 'slot', 'starts_at' => Time::now(), 'duration_min' => 30, 'capacity' => 1,
            'status' => 'scheduled', 'created_at' => Time::now(), 'meeting_id' => 'MHR42']);
        $body = (string) json_encode(['event_type' => 'join_meeting', 'event_id' => 'e2', 'data' => ['meeting_id' => 'MHR42']]);
        $this->deliver($body, $this->signature($body))->assertOk();
        $this->assertSame('live', Store::value("SELECT status FROM sessions WHERE id = 's_live'"));
    }

    public function test_uses_meethour_webhook_secret_when_set_and_rejects_non_json(): void
    {
        $this->env(['MEETHOUR_WEBHOOK_SECRET' => 'whsec']);
        $body = (string) json_encode(['event_type' => 'save_meeting_recording', 'data' => ['meeting_id' => 'M']]);
        $this->deliver($body, $this->signature($body))->assertStatus(401);
        $this->deliver($body, $this->signature($body, 'whsec'))->assertOk();
        $this->deliver('not json', $this->signature('not json', 'whsec'))->assertStatus(422)->assertJson(['error' => 'invalid']);
        $row = Store::one('SELECT * FROM webhook_events');
        $this->assertSame('save_meeting_recording', $row['type']);
        $this->assertNotSame('', $row['event_id']);
    }

    public function test_live_mode_without_a_webhook_secret_accepts_nothing(): void
    {
        $this->liveMode();
        $body = '{"event_type":"test"}';
        $this->deliver($body, $this->signature($body))->assertStatus(401);
        $this->deliver($body, $this->signature($body, ''))->assertStatus(401);
    }

    public function test_keeps_the_latest_200_events(): void
    {
        for ($i = 1; $i <= 205; $i++) {
            $body = (string) json_encode(['event_type' => 'exit_meeting', 'event_id' => "e$i", 'data' => ['meeting_id' => 'M']]);
            $this->deliver($body, $this->signature($body))->assertOk();
        }
        $this->assertSame(200, self::events());
        $this->assertSame('e6', Store::value('SELECT event_id FROM webhook_events ORDER BY seq LIMIT 1'));
        $events = $this->getJson('/api/kit/host/overview', $this->signHost())->json('events');
        $this->assertCount(20, $events);
        $this->assertSame('e205', $events[0]['id']);
    }

    public function test_send_a_test_webhook_signs_a_sample_event_and_posts_it_to_the_kits_own_receiver(): void
    {
        $this->http->on('127.0.0.1*', function (array $r) {
            // Hand the request to the kit's receiver exactly as it arrived.
            $res = $this->postJson('/api/webhooks/meethour', (string) $r['body'], ['X-Signature' => $r['headers']['X-Signature'] ?? '']);

            return FakeHttp::json($res->body(), $res->status());
        });
        $event = $this->postJson('/api/kit/host/webhook-test', [], $this->signHost())->assertOk()->json('event');
        $this->assertSame('test', $event['type']);
        $this->assertSame('TEST', $event['meetingId']);
        $this->assertTrue($event['verified']);
        $sent = $this->http->lastRequest('127.0.0.1');
        $this->assertSame('http://127.0.0.1:8000/api/webhooks/meethour', $sent['url']);
        $this->assertSame('localhost:8000', $sent['headers']['Host']);
        $this->assertTrue(hash_equals(hash_hmac('sha256', (string) $sent['body'], 'demo-secret'), $sent['headers']['X-Signature']));
    }

    public function test_send_a_test_webhook_falls_back_to_the_receiver_when_the_server_cannot_reach_itself(): void
    {
        $this->http->on('127.0.0.1*', fn () => throw new HttpUnreachable('refused'));
        $this->postJson('/api/kit/host/webhook-test', [], $this->signHost())->assertOk()->assertPath('event.type', 'test');
        $this->assertSame(1, self::events());
    }

    public function test_send_a_test_webhook_fails_when_the_receiver_refuses(): void
    {
        $this->http->on('127.0.0.1*', FakeHttp::json(['error' => 'bad_signature'], 401));
        $this->postJson('/api/kit/host/webhook-test', [], $this->signHost())->assertStatus(502)->assertJson(['error' => 'webhook_failed']);
    }
}
