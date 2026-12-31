<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use Drupal\meethour_kit\Kit\KitError;
use Drupal\meethour_kit\Kit\Time;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests the Meet Hour webhook receiver and the test webhook.
 *
 * POST /api/webhooks/meethour: X-Signature = hex HMAC-SHA256 of the raw body; nothing is stored without it.
 */
#[Group('meethour_kit')]
#[RunTestsInSeparateProcesses]
final class WebhookTest extends KitKernelTestBase {

  /**
   * Post a body to the Meet Hour webhook receiver.
   */
  private function deliver(string $body, ?string $signature): TestResponse {
    return $this->postJson('/api/webhooks/meethour', $body, $signature === NULL ? [] : ['X-Signature' => $signature]);
  }

  /**
   * How many webhooks are stored.
   */
  private function events(): int {
    return (int) $this->store()->value('SELECT COUNT(*) FROM {meethour_kit_webhook_events}');
  }

  /**
   * Accepts only correctly signed bodies.
   */
  public function testAcceptsOnlyCorrectlySignedBodies(): void {
    $body = (string) json_encode(['event_type' => 'join_meeting', 'event_id' => 'e1', 'timestamp' => 1767088800, 'data' => ['meeting_id' => 'X']]);
    $this->deliver($body, 'bad')->assertStatus(401)->assertJson(['error' => 'bad_signature']);
    $this->deliver($body, NULL)->assertStatus(401);
    $this->deliver($body, $this->signature($body, 'another-secret'))->assertStatus(401);
    $this->assertSame(0, $this->events());
    $this->deliver($body, strtoupper($this->signature($body)))->assertOk()->assertExactJson(['ok' => TRUE]);
    $event = $this->getJson('/api/kit/host/overview', $this->signHost())->json('events.0');
    $this->assertSame(['id' => 'e1', 'type' => 'join_meeting', 'meetingId' => 'X', 'verified' => TRUE], array_intersect_key($event, array_flip(['id', 'type', 'meetingId', 'verified'])));
    $this->assertSame(['meeting_id' => 'X'], $event['data']);
  }

  /**
   * The signature is over the raw body.
   */
  public function testTheSignatureIsOverTheRawBody(): void {
    $body = '{"event_type":"exit_meeting","data":{"room":"R1"}}';
    // Same JSON, other bytes.
    $reformatted = (string) json_encode(json_decode($body));
    $this->deliver($reformatted . "\n", $this->signature($body))->assertStatus(401);
    $this->deliver($body, $this->signature($body))->assertOk();
    $row = $this->store()->one('SELECT * FROM {meethour_kit_webhook_events}');
    $this->assertSame('R1', $row['meeting_id']);
    $this->assertSame('exit_meeting', $row['type']);
  }

  /**
   * Join meeting marks the matching session live.
   */
  public function testJoinMeetingMarksTheMatchingSessionLive(): void {
    $this->store()->insert('meethour_kit_sessions', ['id' => 's_live', 'title' => 'T', 'kind' => 'slot', 'starts_at' => Time::now(), 'duration_min' => 30, 'capacity' => 1,
      'status' => 'scheduled', 'created_at' => Time::now(), 'meeting_id' => 'MHR42']);
    $body = (string) json_encode(['event_type' => 'join_meeting', 'event_id' => 'e2', 'data' => ['meeting_id' => 'MHR42']]);
    $this->deliver($body, $this->signature($body))->assertOk();
    $this->assertSame('live', $this->store()->value("SELECT status FROM {meethour_kit_sessions} WHERE id = 's_live'"));
  }

  /**
   * Uses meethour webhook secret when set and rejects non JSON.
   */
  public function testUsesMeethourWebhookSecretWhenSetAndRejectsNonJson(): void {
    $this->env(['MEETHOUR_WEBHOOK_SECRET' => 'whsec']);
    $body = (string) json_encode(['event_type' => 'save_meeting_recording', 'data' => ['meeting_id' => 'M']]);
    $this->deliver($body, $this->signature($body))->assertStatus(401);
    $this->deliver($body, $this->signature($body, 'whsec'))->assertOk();
    $this->deliver('not json', $this->signature('not json', 'whsec'))->assertStatus(422)->assertJson(['error' => 'invalid']);
    $row = $this->store()->one('SELECT * FROM {meethour_kit_webhook_events}');
    $this->assertSame('save_meeting_recording', $row['type']);
    $this->assertNotSame('', $row['event_id']);
  }

  /**
   * Live mode without a webhook secret accepts nothing.
   */
  public function testLiveModeWithoutWebhookSecretAcceptsNothing(): void {
    $this->liveMode();
    $body = '{"event_type":"test"}';
    $this->deliver($body, $this->signature($body))->assertStatus(401);
    $this->deliver($body, $this->signature($body, ''))->assertStatus(401);
  }

  /**
   * Keeps the latest 200 events.
   */
  public function testKeepsTheLatest200Events(): void {
    for ($i = 1; $i <= 205; $i++) {
      $body = (string) json_encode(['event_type' => 'exit_meeting', 'event_id' => "e$i", 'data' => ['meeting_id' => 'M']]);
      $this->deliver($body, $this->signature($body))->assertOk();
    }
    $this->assertSame(200, $this->events());
    $this->assertSame('e6', $this->store()->value('SELECT event_id FROM {meethour_kit_webhook_events} ORDER BY seq'));
    $events = $this->getJson('/api/kit/host/overview', $this->signHost())->json('events');
    $this->assertCount(20, $events);
    $this->assertSame('e205', $events[0]['id']);
  }

  /**
   * Send a test webhook signs a sample event and posts it to the kits own receiver.
   */
  public function testSendTestWebhookSignsSampleEventAndPostsItToTheKitsOwnReceiver(): void {
    $this->http->on('127.0.0.1*', function (array $r) {
        // Hand the request to the kit's receiver exactly as it arrived.
      try {
            return $this->kit()->receiveWebhook((string) $r['body'], $r['headers']['X-Signature'] ?? NULL);
      }
      catch (KitError $e) {
                return FakeHttp::json($e->body(), $e->status);
      }
    });
    $event = $this->postJson('/api/kit/host/webhook-test', [], $this->signHost())->assertOk()->json('event');
    $this->assertSame('test', $event['type']);
    $this->assertSame('TEST', $event['meetingId']);
    $this->assertTrue($event['verified']);
    $sent = $this->http->lastRequest('127.0.0.1');
    $this->assertSame('http://127.0.0.1:8080/api/webhooks/meethour', $sent['url']);
    $this->assertSame('localhost:8080', $sent['headers']['Host']);
    $this->assertTrue(hash_equals(hash_hmac('sha256', (string) $sent['body'], 'demo-secret'), $sent['headers']['X-Signature']));
  }

  /**
   * Send a test webhook falls back to the receiver when the server cannot reach itself.
   */
  public function testSendTestWebhookFallsBackToTheReceiverWhenTheServerCannotReachItself(): void {
    $this->http->on('127.0.0.1*', FakeHttp::unreachable());
    $this->postJson('/api/kit/host/webhook-test', [], $this->signHost())->assertOk()->assertPath('event.type', 'test');
    $this->assertSame(1, $this->events());
  }

  /**
   * Send a test webhook fails when the receiver refuses.
   */
  public function testSendTestWebhookFailsWhenTheReceiverRefuses(): void {
    $this->http->on('127.0.0.1*', FakeHttp::json(['error' => 'bad_signature'], 401));
    $this->postJson('/api/kit/host/webhook-test', [], $this->signHost())->assertStatus(502)->assertJson(['error' => 'webhook_failed']);
  }

}
