<?php

namespace Tests\Feature;

use App\Models\KitSession;
use App\Models\WebhookEvent;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** POST /api/webhooks/meethour: X-Signature = hex HMAC-SHA256 of the raw body; nothing is stored without it. */
class WebhookTest extends TestCase
{
    private function deliver(string $body, ?string $signature)
    {
        $server = ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json'];
        if ($signature !== null) {
            $server['HTTP_X_SIGNATURE'] = $signature;
        }

        return $this->call('POST', '/api/webhooks/meethour', [], [], [], $server, $body);
    }

    public function test_accepts_only_correctly_signed_bodies(): void
    {
        $body = json_encode(['event_type' => 'join_meeting', 'event_id' => 'e1', 'timestamp' => 1767088800, 'data' => ['meeting_id' => 'X']]);
        $this->deliver($body, 'bad')->assertStatus(401)->assertJson(['error' => 'bad_signature']);
        $this->deliver($body, null)->assertStatus(401);
        $this->deliver($body, $this->signature($body, 'another-secret'))->assertStatus(401);
        $this->assertSame(0, WebhookEvent::count());
        $this->deliver($body, strtoupper($this->signature($body)))->assertOk()->assertExactJson(['ok' => true]);
        $event = WebhookEvent::query()->latest('seq')->first()->toPublic();
        $this->assertSame(['id' => 'e1', 'type' => 'join_meeting', 'meetingId' => 'X', 'verified' => true], array_intersect_key($event, array_flip(['id', 'type', 'meetingId', 'verified'])));
        $this->assertEquals((object) ['meeting_id' => 'X'], $event['data']);
    }

    public function test_the_signature_is_over_the_raw_body(): void
    {
        $body = '{"event_type":"exit_meeting","data":{"room":"R1"}}';
        $reformatted = json_encode(json_decode($body)); // same JSON, other bytes
        $this->deliver($reformatted."\n", $this->signature($body))->assertStatus(401);
        $this->deliver($body, $this->signature($body))->assertOk();
        $this->assertSame('R1', WebhookEvent::first()->meeting_id);
        $this->assertSame('exit_meeting', WebhookEvent::first()->type);
    }

    public function test_join_meeting_marks_the_matching_session_live(): void
    {
        $s = KitSession::query()->create(['id' => 's_live', 'title' => 'T', 'kind' => 'slot', 'starts_at' => now()->toIso8601ZuluString(), 'duration_min' => 30, 'capacity' => 1,
            'status' => 'scheduled', 'created_at' => now()->toIso8601ZuluString(), 'meeting_id' => 'MHR42']);
        $body = json_encode(['event_type' => 'join_meeting', 'event_id' => 'e2', 'data' => ['meeting_id' => 'MHR42']]);
        $this->deliver($body, $this->signature($body))->assertOk();
        $this->assertSame('live', $s->fresh()->status);
    }

    public function test_uses_meethour_webhook_secret_when_set_and_rejects_non_json(): void
    {
        config(['kit.meethour.webhook_secret' => 'whsec']);
        $body = json_encode(['event_type' => 'save_meeting_recording', 'data' => ['meeting_id' => 'M']]);
        $this->deliver($body, $this->signature($body))->assertStatus(401);
        $this->deliver($body, $this->signature($body, 'whsec'))->assertOk();
        $this->deliver('not json', $this->signature('not json', 'whsec'))->assertStatus(422)->assertJson(['error' => 'invalid']);
        $event = WebhookEvent::first()->toPublic();
        $this->assertSame('save_meeting_recording', $event['type']);
        $this->assertNotSame('', $event['id']);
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
            $body = json_encode(['event_type' => 'exit_meeting', 'event_id' => "e$i", 'data' => ['meeting_id' => 'M']]);
            $this->deliver($body, $this->signature($body))->assertOk();
        }
        $this->assertSame(200, WebhookEvent::count());
        $this->assertSame('e6', WebhookEvent::query()->orderBy('seq')->first()->event_id);
        $events = $this->getJson('/api/kit/host/overview', $this->signHost())->json('events');
        $this->assertCount(20, $events);
        $this->assertSame('e205', $events[0]['id']);
    }

    public function test_send_a_test_webhook_signs_a_sample_event_and_posts_it_to_the_kits_own_receiver(): void
    {
        Http::fake(['127.0.0.1*' => function (Request $r) {
            // Hand the request to the kit's receiver exactly as it arrived.
            $res = $this->call('POST', '/api/webhooks/meethour', [], [], [], ['CONTENT_TYPE' => 'application/json', 'HTTP_X_SIGNATURE' => $r->header('X-Signature')[0] ?? ''], $r->body());

            return Http::response($res->getContent(), $res->getStatusCode());
        }]);
        $event = $this->postJson('/api/kit/host/webhook-test', [], $this->signHost())->assertOk()->json('event');
        $this->assertSame('test', $event['type']);
        $this->assertSame('TEST', $event['meetingId']);
        $this->assertTrue($event['verified']);
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/api/webhooks/meethour') && hash_equals(hash_hmac('sha256', $r->body(), 'demo-secret'), $r->header('X-Signature')[0]));
    }

    public function test_send_a_test_webhook_falls_back_to_the_receiver_when_the_server_cannot_reach_itself(): void
    {
        Http::fake(['127.0.0.1*' => fn () => throw new \Illuminate\Http\Client\ConnectionException('refused')]);
        $this->postJson('/api/kit/host/webhook-test', [], $this->signHost())->assertOk()->assertJsonPath('event.type', 'test');
        $this->assertSame(1, WebhookEvent::count());
    }

    public function test_send_a_test_webhook_fails_when_the_receiver_refuses(): void
    {
        Http::fake(['127.0.0.1*' => Http::response(['error' => 'bad_signature'], 401)]);
        $this->postJson('/api/kit/host/webhook-test', [], $this->signHost())->assertStatus(502)->assertJson(['error' => 'webhook_failed']);
    }
}
