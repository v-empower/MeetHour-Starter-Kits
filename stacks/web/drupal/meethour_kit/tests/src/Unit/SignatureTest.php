<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Unit;

use Drupal\Tests\UnitTestCase;
use Drupal\meethour_kit\Kit\MeetHour;
use Drupal\meethour_kit\Kit\Stripe;
use PHPUnit\Framework\Attributes\Group;

/**
 * Tests both webhook signature checks: Meet Hour's X-Signature and Stripe's Stripe-Signature.
 */
#[Group('meethour_kit')]
final class SignatureTest extends UnitTestCase {

  /**
   * X-Signature is the lowercase hex HMAC-SHA256 of the raw body, compared in constant time.
   */
  public function testMeetHourSignature(): void {
    $body = '{"event_type":"join_meeting","data":{"meeting_id":"MHR1"}}';
    $signature = hash_hmac('sha256', $body, 'secret');
    $this->assertSame($signature, MeetHour::sign($body, 'secret'));
    $this->assertTrue(MeetHour::verifySignature($body, $signature, 'secret'));
    $this->assertTrue(MeetHour::verifySignature($body, ' ' . strtoupper($signature) . ' ', 'secret'));
    $this->assertFalse(MeetHour::verifySignature($body . ' ', $signature, 'secret'));
    $this->assertFalse(MeetHour::verifySignature($body, $signature, 'other'));
    $this->assertFalse(MeetHour::verifySignature($body, NULL, 'secret'));
    $this->assertFalse(MeetHour::verifySignature($body, '', 'secret'));
    // No secret never matches, not even an empty-key signature.
    $this->assertFalse(MeetHour::verifySignature($body, hash_hmac('sha256', $body, ''), ''));
  }

  /**
   * Stripe-Signature is "t=<unix>,v1=<hex>": HMAC-SHA256 of "<t>.<raw body>", within 300 seconds.
   */
  public function testStripeSignature(): void {
    $body = '{"type":"checkout.session.completed"}';
    $now = 1_798_000_000;
    $header = Stripe::signatureHeader($body, 'whsec_1', $now);
    $this->assertSame('t=' . $now . ',v1=' . hash_hmac('sha256', $now . '.' . $body, 'whsec_1'), $header);
    $this->assertTrue(Stripe::verifySignature($body, $header, 'whsec_1', $now));
    $this->assertTrue(Stripe::verifySignature($body, $header, 'whsec_1', $now + 300));
    $this->assertFalse(Stripe::verifySignature($body, $header, 'whsec_1', $now + 301));
    $this->assertFalse(Stripe::verifySignature($body, $header, 'whsec_1', $now - 301));
    $this->assertFalse(Stripe::verifySignature($body . ' ', $header, 'whsec_1', $now));
    $this->assertFalse(Stripe::verifySignature($body, $header, 'whsec_2', $now));
    $this->assertFalse(Stripe::verifySignature($body, $header, '', $now));
    $this->assertFalse(Stripe::verifySignature($body, NULL, 'whsec_1', $now));
    $this->assertFalse(Stripe::verifySignature($body, 't=1,v1=bad', 'whsec_1', $now));
    $this->assertFalse(Stripe::verifySignature($body, 'v1=' . hash_hmac('sha256', $now . '.' . $body, 'whsec_1'), 'whsec_1', $now));
    // Several v1 values (a secret being rolled): one matching is enough.
    $rolled = 't=' . $now . ',v1=' . str_repeat('0', 64) . ',v1=' . hash_hmac('sha256', $now . '.' . $body, 'whsec_1');
    $this->assertTrue(Stripe::verifySignature($body, $rolled, 'whsec_1', $now));
  }

}
